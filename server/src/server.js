import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { StorageEngine } from './storage.js';
import { AuthManager } from './auth.js';
import { AIGateway } from './ai.js';
import { WebSocketHub } from './ws.js';

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function guessMime(filePath) {
  return MIME_MAP[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendStealth404(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('');
}

async function readBodyBuffer(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('请求体超过大小限制');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req, 2 * 1024 * 1024);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    const err = new Error('无效的 JSON 请求体');
    err.statusCode = 400;
    throw err;
  }
}

export async function createZDropServer(overrides = {}) {
  const config = loadConfig(overrides);
  const storage = new StorageEngine(config);
  await storage.init();

  const auth = new AuthManager(config, storage);
  await auth.init();

  const ai = new AIGateway(config, storage, overrides.fetchImpl || globalThis.fetch);
  await ai.init();

  const wsHub = new WebSocketHub();

  function extractBearer(req, urlObj) {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) return h.slice(7).trim();
    return urlObj?.searchParams.get('token') || '';
  }

  function checkClientSecret(req) {
    if (!config.clientAppSecret) return true;
    const provided = req.headers['x-zdrop-client-secret'] || '';
    return provided === config.clientAppSecret;
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = req.method || 'GET';

    // 纯客户端隐身策略：非 /api/* 路径（例如浏览器直接打开首页）直接返回空白 404
    if (!pathname.startsWith('/api/')) {
      return sendStealth404(res);
    }

    // 边缘客户端握手密钥校验（配置后，非本客户端请求一律返空 404 彻底隐身）
    if (pathname !== '/api/health' && !checkClientSecret(req)) {
      return sendStealth404(res);
    }

    try {
      // ---------- 1. 公开基础接口 ----------
      if (method === 'GET' && pathname === '/api/health') {
        const disk = await storage.getDiskStatus();
        return sendJson(res, 200, { ok: true, initialized: auth.isInitialized(), disk });
      }

      if (method === 'POST' && pathname === '/api/setup') {
        const body = await readJsonBody(req);
        const result = await auth.setupAdmin(body);
        return sendJson(res, 201, result);
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown';
        const result = await auth.loginWithPassword({ ...body, ip });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && pathname === '/api/auth/join') {
        const body = await readJsonBody(req);
        const result = await auth.redeemInvite(body);
        return sendJson(res, 201, result);
      }

      // ---------- 以下接口均需登录鉴权 ----------
      const token = extractBearer(req, urlObj);
      const session = auth.authenticateToken(token);
      if (!session) {
        return sendJson(res, 401, { error: '未登录或设备凭证已失效' });
      }
      const { user, device } = session;

      // ---------- 2. 用户与家庭管理 ----------
      if (method === 'GET' && pathname === '/api/me') {
        const [disk, usedBytes] = await Promise.all([
          storage.getDiskStatus(),
          storage.getUserUsedBytes(user.dir)
        ]);
        return sendJson(res, 200, { user: auth.toPublicUser(user), device, usedBytes, disk });
      }

      if (method === 'PATCH' && pathname === '/api/me') {
        const body = await readJsonBody(req);
        const updated = await auth.updateProfile(user.id, body);
        return sendJson(res, 200, { user: updated });
      }

      if (method === 'POST' && pathname === '/api/auth/invites') {
        const body = await readJsonBody(req);
        const invite = auth.createInvite(user, body);
        return sendJson(res, 201, { invite });
      }

      if (method === 'GET' && pathname === '/api/users') {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可查看家庭成员列表' });
        const users = await auth.listUsersWithUsage();
        return sendJson(res, 200, { users });
      }

      const deleteUserMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
      if (method === 'DELETE' && deleteUserMatch) {
        const deleteFiles = urlObj.searchParams.get('deleteFiles') === 'true';
        const removed = await auth.deleteUser(user, deleteUserMatch[1], { deleteFiles });
        if (!removed) return sendJson(res, 404, { error: '成员不存在' });
        for (const d of removed.devices || []) wsHub.disconnectDevice(d.id);
        return sendJson(res, 200, { ok: true, preservedFiles: !deleteFiles });
      }

      if (method === 'POST' && pathname === '/api/admin/reindex') {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可重建索引' });
        await storage.rebuildIndex();
        return sendJson(res, 200, { ok: true, indexedCount: storage.notesByPath.size });
      }

      const revokeMatch = pathname.match(/^\/api\/users\/([^/]+)\/devices\/([^/]+)$/);
      if (method === 'DELETE' && revokeMatch) {
        const ok = await auth.revokeDevice(user, revokeMatch[1], revokeMatch[2]);
        if (ok) wsHub.disconnectDevice(revokeMatch[2]);
        return sendJson(res, ok ? 200 : 404, { ok });
      }

      // ---------- 3. 笔记与消息记录 ----------
      if (method === 'GET' && pathname === '/api/tags') {
        const tags = storage.listTags(user.dir, { space: urlObj.searchParams.get('space') || 'private' });
        return sendJson(res, 200, { tags });
      }

      if (method === 'GET' && pathname === '/api/notes/sync') {
        const since = urlObj.searchParams.get('since') || '';
        const space = urlObj.searchParams.get('space') || 'private';
        const includeShared = urlObj.searchParams.get('includeShared') === 'true';
        const notes = storage.listNotesSince(user.dir, since, { space, includeShared });
        return sendJson(res, 200, { notes, serverTime: new Date().toISOString() });
      }

      if (method === 'GET' && pathname === '/api/notes') {
        const notes = storage.listNotes(user.dir, {
          space: urlObj.searchParams.get('space') || 'private',
          type: urlObj.searchParams.get('type') || undefined,
          tag: urlObj.searchParams.get('tag') || undefined,
          pinned: urlObj.searchParams.get('pinned') || undefined,
          q: urlObj.searchParams.get('q') || undefined
        });
        return sendJson(res, 200, { notes });
      }

      if (method === 'POST' && pathname === '/api/notes') {
        const body = await readJsonBody(req);
        const space = body.space === 'shared' ? 'shared' : 'private';
        const note = await storage.createNote({
          user,
          space,
          content: String(body.content || ''),
          device: body.device || device.name,
          type: body.type,
          pinned: Boolean(body.pinned),
          noAI: Boolean(body.noAI),
          attachments: Array.isArray(body.attachments) ? body.attachments : []
        });

        const evt = { event: 'note.created', space, note };
        if (space === 'shared') wsHub.broadcastToAll(evt);
        else wsHub.broadcastToUser(user.id, evt);

        // 若开启自动解析且未标记绝密，后台异步触发 AI 摘要与打标签
        if (ai.autoEnrich && !note.noAI && ai.providers.some((p) => p.enabled)) {
          ai.enrichNote(user.dir, note.id)
            .then((enriched) => {
              if (!enriched) return;
              const upEvt = { event: 'note.updated', space, note: enriched.note };
              if (space === 'shared') wsHub.broadcastToAll(upEvt);
              else wsHub.broadcastToUser(user.id, upEvt);
            })
            .catch(() => {});
        }

        return sendJson(res, 201, { note });
      }

      const noteMatch = pathname.match(/^\/api\/notes\/([^/]+)$/);
      if (noteMatch) {
        const noteId = decodeURIComponent(noteMatch[1]);
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = await storage.updateNote(user.dir, noteId, body);
          if (!updated) return sendJson(res, 404, { error: '记录不存在或无权访问' });
          const evt = { event: 'note.updated', space: updated.space, note: updated };
          if (updated.space === 'shared') wsHub.broadcastToAll(evt);
          else wsHub.broadcastToUser(user.id, evt);
          return sendJson(res, 200, { note: updated });
        }
        if (method === 'DELETE') {
          const existing = storage.findNoteForUser(user.dir, noteId);
          const deleteFiles = urlObj.searchParams.get('deleteFiles') === 'true';
          const ok = await storage.deleteNote(user.dir, noteId, { deleteFiles });
          if (!ok) return sendJson(res, 404, { error: '记录不存在或无权访问' });
          const evt = { event: 'note.deleted', space: existing.space, id: noteId };
          if (existing.space === 'shared') wsHub.broadcastToAll(evt);
          else wsHub.broadcastToUser(user.id, evt);
          return sendJson(res, 200, { ok: true, deletedFiles: deleteFiles });
        }
      }

      // ---------- 4. 附件上传（直传 + 大文件分片）与 Range 流式预览/下载 ----------
      if (method === 'POST' && pathname === '/api/uploads/init') {
        const body = await readJsonBody(req);
        const meta = await storage.initChunkUpload({
          userDir: user.dir,
          space: body.space,
          filename: body.filename,
          mime: body.mime,
          totalSize: body.totalSize,
          totalChunks: body.totalChunks
        });
        return sendJson(res, 201, { upload: meta });
      }

      const abortUploadMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
      if (method === 'DELETE' && abortUploadMatch) {
        const ok = await storage.abortChunkUpload(user.dir, abortUploadMatch[1]);
        return sendJson(res, 200, { ok });
      }

      const chunkMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/(\d+)$/);
      if (method === 'PUT' && chunkMatch) {
        const buf = await readBodyBuffer(req, 32 * 1024 * 1024); // 单片最大 32MB
        const progress = await storage.writeUploadChunk(user.dir, chunkMatch[1], chunkMatch[2], buf);
        return sendJson(res, 200, progress);
      }

      const completeMatch = pathname.match(/^\/api\/uploads\/([^/]+)\/complete$/);
      if (method === 'POST' && completeMatch) {
        const body = await readJsonBody(req);
        const { space, attachment } = await storage.completeChunkUpload(user.dir, completeMatch[1]);
        const note = await storage.createNote({
          user,
          space,
          content: String(body.content || `上传了文件 ${attachment.name}`),
          device: body.device || device.name,
          noAI: Boolean(body.noAI),
          attachments: [attachment]
        });
        const evt = { event: 'note.created', space, note };
        if (space === 'shared') wsHub.broadcastToAll(evt);
        else wsHub.broadcastToUser(user.id, evt);
        return sendJson(res, 201, { attachment, note });
      }

      if (method === 'POST' && pathname === '/api/files') {
        const rawName = decodeURIComponent(req.headers['x-filename'] || 'upload.bin');
        const mime = req.headers['content-type'] || 'application/octet-stream';
        const space = req.headers['x-space'] === 'shared' ? 'shared' : 'private';
        const noteContent = decodeURIComponent(req.headers['x-note-content'] || '');
        const noAI = req.headers['x-no-ai'] === 'true';

        const buf = await readBodyBuffer(req, config.maxUploadBytes);
        const attachment = await storage.saveAttachment(user.dir, space, rawName, mime, buf);
        const note = await storage.createNote({
          user,
          space,
          content: noteContent || `上传了文件 ${attachment.name}`,
          device: req.headers['x-device'] || device.name,
          noAI,
          attachments: [attachment]
        });

        const evt = { event: 'note.created', space, note };
        if (space === 'shared') wsHub.broadcastToAll(evt);
        else wsHub.broadcastToUser(user.id, evt);

        return sendJson(res, 201, { attachment, note });
      }

      if (method === 'GET' && pathname.startsWith('/api/files/')) {
        const relPath = decodeURIComponent(pathname.slice('/api/files/'.length));
        const { abs } = storage.resolveScopedPath(user.dir, relPath);
        let st;
        try {
          st = await fs.stat(abs);
          if (!st.isFile()) throw new Error('not file');
        } catch {
          return sendJson(res, 404, { error: '文件不存在' });
        }

        const total = st.size;
        const contentType = guessMime(abs);
        const isInline = urlObj.searchParams.get('inline') === '1';
        const disposition = `${isInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.basename(abs))}`;
        const rangeHeader = req.headers.range;

        if (rangeHeader && rangeHeader.startsWith('bytes=')) {
          const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
          const start = startStr ? Number(startStr) : 0;
          const end = endStr ? Math.min(Number(endStr), total - 1) : total - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start < 0 || start >= total) {
            res.writeHead(416, { 'Content-Range': `bytes */${total}` });
            return res.end();
          }
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Disposition': disposition
          });
          createReadStream(abs, { start, end }).pipe(res);
          return;
        }

        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': total,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': disposition
        });
        createReadStream(abs).pipe(res);
        return;
      }

      // ---------- 5. 多模型 AI 网关管理与智能能力 ----------
      if (method === 'GET' && pathname === '/api/ai/providers') {
        return sendJson(res, 200, ai.getPublicState());
      }

      if (method === 'POST' && pathname === '/api/ai/providers') {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可管理大模型 API' });
        const body = await readJsonBody(req);
        const provider = await ai.addProvider(body);
        return sendJson(res, 201, { provider, state: ai.getPublicState() });
      }

      if (method === 'PATCH' && pathname === '/api/ai/settings') {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可修改 AI 网关设置' });
        const body = await readJsonBody(req);
        const state = await ai.setSettings(body);
        return sendJson(res, 200, state);
      }

      const aiTestMatch = pathname.match(/^\/api\/ai\/providers\/([^/]+)\/test$/);
      if (method === 'POST' && aiTestMatch) {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可测试模型渠道' });
        const result = await ai.testProvider(aiTestMatch[1]);
        return sendJson(res, 200, result);
      }

      const aiProvMatch = pathname.match(/^\/api\/ai\/providers\/([^/]+)$/);
      if (aiProvMatch) {
        if (user.role !== 'admin') return sendJson(res, 403, { error: '仅管理员可管理大模型 API' });
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const provider = await ai.updateProvider(aiProvMatch[1], body);
          return sendJson(res, provider ? 200 : 404, { provider, state: ai.getPublicState() });
        }
        if (method === 'DELETE') {
          const ok = await ai.deleteProvider(aiProvMatch[1]);
          return sendJson(res, ok ? 200 : 404, { ok, state: ai.getPublicState() });
        }
      }

      const enrichMatch = pathname.match(/^\/api\/ai\/notes\/([^/]+)\/enrich$/);
      if (method === 'POST' && enrichMatch) {
        const result = await ai.enrichNote(user.dir, decodeURIComponent(enrichMatch[1]));
        if (!result) return sendJson(res, 404, { error: '记录不存在或无权访问' });
        return sendJson(res, 200, result);
      }

      const visionMatch = pathname.match(/^\/api\/ai\/notes\/([^/]+)\/vision$/);
      if (method === 'POST' && visionMatch) {
        const body = await readJsonBody(req);
        const result = await ai.analyzeImageNote(user.dir, decodeURIComponent(visionMatch[1]), body);
        if (!result) return sendJson(res, 404, { error: '记录不存在或无权访问' });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && pathname === '/api/ai/chat') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.messages) || body.messages.length === 0) {
          return sendJson(res, 400, { error: 'messages 不能为空' });
        }
        const result = await ai.chat(body.messages, {
          capability: body.capability || 'text',
          preferredProviderId: body.preferredProviderId || null,
          temperature: body.temperature ?? 0.3
        });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && pathname === '/api/ai/ask') {
        const body = await readJsonBody(req);
        if (!body.question) return sendJson(res, 400, { error: '请输入提问内容' });
        const result = await ai.askPersonalAssistant(user.dir, body.question, {
          includeShared: body.includeShared !== false,
          preferredProviderId: body.preferredProviderId || null
        });
        return sendJson(res, 200, result);
      }

      return sendStealth404(res);
    } catch (err) {
      const code = err.statusCode || 500;
      return sendJson(res, code, { error: err.message || 'Internal Server Error' });
    }
  });

  // WebSocket 实时推送升级处理
  server.on('upgrade', (req, socket) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname !== '/ws' || !checkClientSecret(req)) {
      socket.destroy();
      return;
    }
    const token = extractBearer(req, urlObj);
    const session = auth.authenticateToken(token);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wsHub.handleUpgrade(req, socket, session);
  });

  return {
    server,
    config,
    storage,
    auth,
    ai,
    wsHub,
    listen: () =>
      new Promise((resolve) => {
        server.listen(config.port, config.host, () => {
          const addr = server.address();
          resolve({ port: addr.port, host: addr.address });
        });
      }),
    close: () =>
      new Promise((resolve) => {
        for (const c of wsHub.clients) c.socket.destroy();
        server.close(() => resolve());
      })
  };
}

// 直接运行 `node src/server.js` 时自动启动
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const app = await createZDropServer();
  const { port, host } = await app.listen();
  console.log(`[ZDrop] Pure-API stealth server listening on http://${host}:${port}`);
  console.log(`[ZDrop] Data directory: ${app.config.dataDir}`);
  console.log(`[ZDrop] Initialized: ${app.auth.isInitialized()}`);
}
