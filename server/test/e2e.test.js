import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createZDropServer } from '../src/server.js';

const CLIENT_SECRET = 'test-client-handshake-secret';

async function api(baseUrl, method, urlPath, { token, body, headers = {}, rawBody } = {}) {
  const h = {
    'X-ZDrop-Client-Secret': CLIENT_SECRET,
    ...headers
  };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload = rawBody;
  if (body !== undefined) {
    h['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const resp = await fetch(`${baseUrl}${urlPath}`, { method, headers: h, body: payload });
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: resp.status, text, json };
}

test('ZDrop 后端全链路端到端测试：隐身安全 + 多账号自助入驻 + 纯文件隔离 + 多模型AI自动Fallback', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zdrop-e2e-'));

  // Mock 外部大模型 API：provider-1 模拟 429 限额，provider-2 正常返回
  const llmCalls = [];
  const mockFetch = async (url, opts) => {
    const reqBody = JSON.parse(opts.body);
    llmCalls.push({ url, model: reqBody.model, messages: reqBody.messages });

    if (url.includes('primary.mock')) {
      return new Response('Rate limit exceeded', { status: 429 });
    }
    if (url.includes('backup.mock')) {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '根据你的记录，12月报销发票总额为 380 元。' } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const app = await createZDropServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: path.join(tmpRoot, 'FileHelper'),
    clientAppSecret: CLIENT_SECRET,
    minFreeBytes: 1024, // 测试环境调低阈值
    fetchImpl: mockFetch
  });

  const { port } = await app.listen();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. 公网隐身测试：直接打开根路径返回空 404；不带客户端握手密钥访问 API 也返回空 404
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 404);
    assert.equal(await rootRes.text(), '');

    const noSecretRes = await fetch(`${baseUrl}/api/notes`);
    assert.equal(noSecretRes.status, 404);

    // 2. 首次初始化管理员，随后关闭公开注册
    const setupRes = await api(baseUrl, 'POST', '/api/setup', {
      body: { name: '老邓', dir: 'admin', password: 'StrongPassword123', deviceName: 'Win11-Mini' }
    });
    assert.equal(setupRes.status, 201);
    const adminToken = setupRes.json.token;
    assert.equal(setupRes.json.user.dir, 'admin');

    const setupAgain = await api(baseUrl, 'POST', '/api/setup', {
      body: { name: '黑客', password: 'Password123' }
    });
    assert.equal(setupAgain.status, 403);

    // 3. 管理员生成一次性邀请码，家人 A 扫码自助入驻（留空目录名 -> 自动生成 u_xxxxxx）
    const inv1 = await api(baseUrl, 'POST', '/api/auth/invites', { token: adminToken, body: {} });
    assert.equal(inv1.status, 201);
    const code1 = inv1.json.invite.code;

    const joinA = await api(baseUrl, 'POST', '/api/auth/join', {
      body: { code: code1, name: '老妈', customDir: '', deviceName: 'Xiaomi-15' }
    });
    assert.equal(joinA.status, 201);
    assert.match(joinA.json.user.dir, /^u_[0-9a-f]{6}$/);
    const momToken = joinA.json.token;
    const momUser = joinA.json.user;
    const momDevice = joinA.json.device;

    // 同一邀请码二次使用必须失效
    const joinReuse = await api(baseUrl, 'POST', '/api/auth/join', {
      body: { code: code1, name: '路人' }
    });
    assert.equal(joinReuse.status, 400);

    // 验证极空间《目录对照表.txt》已自动生成
    const readmeTxt = await fs.readFile(path.join(tmpRoot, 'FileHelper', 'users', '目录对照表.txt'), 'utf8');
    assert.ok(readmeTxt.includes('老妈'));
    assert.ok(readmeTxt.includes(momUser.dir));

    // 4. 管理员发普通笔记、绝密笔记（noAI）、上传附件、以及家庭共享消息
    const note1 = await api(baseUrl, 'POST', '/api/notes', {
      token: adminToken,
      body: { content: '12月出差打车报销发票 380 元 #报销', space: 'private' }
    });
    assert.equal(note1.status, 201);
    // 验证物理磁盘真实生成了 .md 文件
    const mdFileAbs = path.join(tmpRoot, 'FileHelper', note1.json.note.mdPath);
    const mdRaw = await fs.readFile(mdFileAbs, 'utf8');
    assert.ok(mdRaw.includes('12月出差打车报销发票 380 元'));

    const secretNote = await api(baseUrl, 'POST', '/api/notes', {
      token: adminToken,
      body: { content: '银行卡支付密码 999888 #绝密', space: 'private', noAI: true }
    });
    assert.equal(secretNote.status, 201);

    const uploadRes = await api(baseUrl, 'POST', '/api/files', {
      token: adminToken,
      headers: {
        'X-Filename': encodeURIComponent('财务合同.txt'),
        'Content-Type': 'text/plain',
        'X-Space': 'private'
      },
      rawBody: Buffer.from('绝密合同正文内容', 'utf8')
    });
    assert.equal(uploadRes.status, 201);
    const adminFileRel = uploadRes.json.attachment.path;

    // 家庭共享消息
    const sharedRes = await api(baseUrl, 'POST', '/api/notes', {
      token: adminToken,
      body: { content: '周末采购牛奶和鸡蛋 #家庭', space: 'shared' }
    });
    assert.equal(sharedRes.status, 201);

    // 5. 严格多账号物理隔离测试：老妈绝对不能下载管理员的文件，也看不到管理员的私密笔记
    const stealFile = await api(baseUrl, 'GET', `/api/files/${encodeURIComponent(adminFileRel)}`, { token: momToken });
    assert.equal(stealFile.status, 403);

    const momPrivate = await api(baseUrl, 'GET', '/api/notes?space=private', { token: momToken });
    assert.equal(momPrivate.status, 200);
    assert.ok(momPrivate.json.notes.every((n) => n.authorDir === momUser.dir));

    const momShared = await api(baseUrl, 'GET', '/api/notes?space=shared', { token: momToken });
    assert.equal(momShared.status, 200);
    assert.equal(momShared.json.notes.length, 1);

    // 6. 多大模型 API 池 + 429 限额自动 Fallback + 绝密隐私红线测试
    const p1 = await api(baseUrl, 'POST', '/api/ai/providers', {
      token: adminToken,
      body: {
        name: '主模型-限额模拟',
        baseUrl: 'https://primary.mock/v1',
        apiKey: 'sk-primary-secret-key-1234',
        model: 'gemini-2.5-flash',
        priority: 1
      }
    });
    assert.equal(p1.status, 201);
    assert.equal(p1.json.provider.apiKeyHint, 'sk-p****1234'); // Key 已脱敏

    const p2 = await api(baseUrl, 'POST', '/api/ai/providers', {
      token: adminToken,
      body: {
        name: '备用模型-DeepSeek',
        baseUrl: 'https://backup.mock/v1',
        apiKey: 'sk-backup-secret-key-5678',
        model: 'deepseek-chat',
        priority: 2
      }
    });
    assert.equal(p2.status, 201);

    // 发起 @AI 问答：主模型 429 后应自动切到备用模型并成功返回，且绝密笔记不得泄露给大模型
    const askRes = await api(baseUrl, 'POST', '/api/ai/ask', {
      token: adminToken,
      body: { question: '12月报销发票多少钱？密码是多少？' }
    });
    assert.equal(askRes.status, 200);
    assert.equal(askRes.json.fallbackOccurred, true);
    assert.equal(askRes.json.usedProvider.name, '备用模型-DeepSeek');
    assert.ok(askRes.json.answer.includes('380'));

    // 确认发给大模型的上下文中绝对不包含 noAI 绝密笔记内容
    const lastSentPrompt = JSON.stringify(llmCalls[llmCalls.length - 1].messages);
    assert.ok(!lastSentPrompt.includes('999888'), '绝密笔记不得发送给外部大模型');

    // 手动触发绝密笔记 AI 解析也必须被 403 拒绝
    const enrichSecret = await api(baseUrl, 'POST', `/api/ai/notes/${secretNote.json.note.id}/enrich`, {
      token: adminToken
    });
    assert.equal(enrichSecret.status, 403);

    // 管理员手动一键切换主模型到备用模型
    const switchRes = await api(baseUrl, 'PATCH', '/api/ai/settings', {
      token: adminToken,
      body: { activeProviderId: p2.json.provider.id }
    });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.json.activeProviderId, p2.json.provider.id);

    // 7. 大文件分片上传 + HTTP Range 206 流式预览测试
    const initUp = await api(baseUrl, 'POST', '/api/uploads/init', {
      token: adminToken,
      body: { space: 'private', filename: 'demo.png', mime: 'image/png', totalSize: 12, totalChunks: 2 }
    });
    assert.equal(initUp.status, 201);
    const upId = initUp.json.upload.uploadId;

    const c0 = await api(baseUrl, 'PUT', `/api/uploads/${upId}/0`, {
      token: adminToken,
      rawBody: Buffer.from('PNG_HE')
    });
    assert.equal(c0.status, 200);
    const c1 = await api(baseUrl, 'PUT', `/api/uploads/${upId}/1`, {
      token: adminToken,
      rawBody: Buffer.from('ADER!!')
    });
    assert.equal(c1.status, 200);

    const doneUp = await api(baseUrl, 'POST', `/api/uploads/${upId}/complete`, {
      token: adminToken,
      body: { content: '发票截图 #发票' }
    });
    assert.equal(doneUp.status, 201);
    assert.equal(doneUp.json.attachment.size, 12);

    // 验证 HTTP Range 206 流式分段读取
    const rangeRes = await fetch(
      `${baseUrl}/api/files/${encodeURIComponent(doneUp.json.attachment.path)}?inline=1`,
      {
        headers: {
          'X-ZDrop-Client-Secret': CLIENT_SECRET,
          Authorization: `Bearer ${adminToken}`,
          Range: 'bytes=0-5'
        }
      }
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'image/png');
    assert.equal(await rangeRes.text(), 'PNG_HE');

    // 8. 多模态识图 OCR + 通用 /api/ai/chat 转发测试
    const pVision = await api(baseUrl, 'POST', '/api/ai/providers', {
      token: adminToken,
      body: {
        name: '视觉模型',
        baseUrl: 'https://backup.mock/v1',
        apiKey: 'sk-vision-9999',
        model: 'gemini-2.5-flash',
        capabilities: ['text', 'vision'],
        priority: 3
      }
    });
    assert.equal(pVision.status, 201);

    const visionRes = await api(baseUrl, 'POST', `/api/ai/notes/${doneUp.json.note.id}/vision`, {
      token: adminToken,
      body: {}
    });
    assert.equal(visionRes.status, 200);
    assert.ok(visionRes.json.note.aiSummary.includes('380'));

    const genericChat = await api(baseUrl, 'POST', '/api/ai/chat', {
      token: adminToken,
      body: { messages: [{ role: 'user', content: '你好' }] }
    });
    assert.equal(genericChat.status, 200);

    // 9. 增量同步 + 标签统计 + 改昵称 + 删除成员（默认保留磁盘文件）
    const tagsRes = await api(baseUrl, 'GET', '/api/tags?space=private', { token: adminToken });
    assert.equal(tagsRes.status, 200);
    assert.ok(tagsRes.json.tags.some((t) => t.tag === '报销'));

    const syncRes = await api(baseUrl, 'GET', '/api/notes/sync?since=2020-01-01T00:00:00.000Z&includeShared=true', {
      token: adminToken
    });
    assert.equal(syncRes.status, 200);
    assert.ok(syncRes.json.notes.length >= 4);

    const renameRes = await api(baseUrl, 'PATCH', '/api/me', {
      token: momToken,
      body: { name: '妈妈大人' }
    });
    assert.equal(renameRes.status, 200);
    assert.equal(renameRes.json.user.name, '妈妈大人');

    // 10. 设备踢下线 & 删除成员（默认保留极空间文件夹）
    const revokeRes = await api(baseUrl, 'DELETE', `/api/users/${momUser.id}/devices/${momDevice.id}`, {
      token: adminToken
    });
    assert.equal(revokeRes.status, 200);

    const momAfterKick = await api(baseUrl, 'GET', '/api/me', { token: momToken });
    assert.equal(momAfterKick.status, 401);

    const delUserRes = await api(baseUrl, 'DELETE', `/api/users/${momUser.id}`, { token: adminToken });
    assert.equal(delUserRes.status, 200);
    assert.equal(delUserRes.json.preservedFiles, true);
    // 确认极空间磁盘上老妈的文件夹被安全保留
    const momDirStat = await fs.stat(path.join(tmpRoot, 'FileHelper', 'users', momUser.dir));
    assert.ok(momDirStat.isDirectory());
  } finally {
    await app.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});
