import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { randomHex } from './crypto.js';

/**
 * 清洗文件名，禁止路径穿越字符与非法字符
 */
export function sanitizeFilename(name) {
  const base = path.basename(String(name || 'file'));
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || `file_${randomHex(3)}`;
}

/**
 * 清洗用户自定义目录名（允许字母、数字、下划线、连字符、中文，禁止路径穿越）
 */
export function sanitizeUserDir(dir) {
  if (!dir) return '';
  const cleaned = String(dir)
    .trim()
    .replace(/[<>:"/\\|?*\s.\x00-\x1f]+/g, '')
    .slice(0, 32);
  if (!cleaned || cleaned === 'shared' || cleaned === 'admin_system') return '';
  return cleaned;
}

/**
 * 序列化单条记录为带 YAML Frontmatter 的纯 Markdown 文件
 */
export function serializeNoteMarkdown(note) {
  const meta = {
    id: note.id,
    time: note.time,
    author: note.author,
    authorDir: note.authorDir,
    device: note.device || 'Unknown',
    space: note.space || 'private',
    type: note.type || 'text',
    pinned: Boolean(note.pinned),
    noAI: Boolean(note.noAI),
    tags: Array.isArray(note.tags) ? note.tags : [],
    aiSummary: note.aiSummary || '',
    attachments: Array.isArray(note.attachments) ? note.attachments : []
  };

  // 使用 JSON 兼容的 YAML Frontmatter（标准 YAML 1.2 完全兼容 JSON 字面量，解析零歧义）
  const lines = [
    '---',
    `id: ${JSON.stringify(meta.id)}`,
    `time: ${JSON.stringify(meta.time)}`,
    `author: ${JSON.stringify(meta.author)}`,
    `authorDir: ${JSON.stringify(meta.authorDir)}`,
    `device: ${JSON.stringify(meta.device)}`,
    `space: ${JSON.stringify(meta.space)}`,
    `type: ${JSON.stringify(meta.type)}`,
    `pinned: ${meta.pinned}`,
    `noAI: ${meta.noAI}`,
    `tags: ${JSON.stringify(meta.tags)}`,
    `aiSummary: ${JSON.stringify(meta.aiSummary)}`,
    `attachments: ${JSON.stringify(meta.attachments)}`,
    '---',
    '',
    note.content || ''
  ];
  return lines.join('\n');
}

/**
 * 解析带 YAML Frontmatter 的纯 Markdown 文件
 */
export function parseNoteMarkdown(raw, relMdPath) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      id: path.basename(relMdPath, '.md'),
      time: new Date().toISOString(),
      author: 'Unknown',
      authorDir: '',
      device: 'File',
      space: relMdPath.startsWith('shared/') ? 'shared' : 'private',
      type: 'text',
      pinned: false,
      noAI: false,
      tags: [],
      aiSummary: '',
      attachments: [],
      content: raw.trim(),
      mdPath: relMdPath
    };
  }

  const headerLines = match[1].split(/\r?\n/);
  const meta = {};
  for (const line of headerLines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const valStr = line.slice(idx + 1).trim();
    try {
      meta[key] = JSON.parse(valStr);
    } catch {
      meta[key] = valStr;
    }
  }

  return {
    id: meta.id || path.basename(relMdPath, '.md'),
    time: meta.time || new Date().toISOString(),
    author: meta.author || 'Unknown',
    authorDir: meta.authorDir || '',
    device: meta.device || 'Unknown',
    space: meta.space || (relMdPath.startsWith('shared/') ? 'shared' : 'private'),
    type: meta.type || 'text',
    pinned: Boolean(meta.pinned),
    noAI: Boolean(meta.noAI),
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    aiSummary: meta.aiSummary || '',
    attachments: Array.isArray(meta.attachments) ? meta.attachments : [],
    content: (match[2] || '').replace(/^\r?\n/, ''),
    mdPath: relMdPath
  };
}

export function extractTagsFromContent(text) {
  const matches = String(text || '').match(/#([^\s#]+)/g);
  return matches ? [...new Set(matches.map((t) => t.slice(1)))] : [];
}

function getMonthFolder(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getTimeStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

async function calcDirSize(dirPath) {
  let total = 0;
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await calcDirSize(full);
      } else if (entry.isFile()) {
        const st = await fs.stat(full);
        total += st.size;
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export class StorageEngine {
  constructor(config) {
    this.config = config;
    this.masterSecret = config.masterSecret;
    // 内存索引：key = mdPath -> note 对象
    this.notesByPath = new Map();
  }

  async init() {
    await fs.mkdir(this.config.systemDir, { recursive: true });
    await fs.mkdir(this.config.usersRootDir, { recursive: true });
    await fs.mkdir(path.join(this.config.sharedDir, 'notes'), { recursive: true });
    await fs.mkdir(path.join(this.config.sharedDir, 'files'), { recursive: true });

    // 确保拥有持久化 masterSecret
    if (!this.masterSecret) {
      const keyFile = path.join(this.config.systemDir, 'master.key');
      try {
        this.masterSecret = (await fs.readFile(keyFile, 'utf8')).trim();
      } catch {
        this.masterSecret = crypto.randomBytes(32).toString('hex');
        await fs.writeFile(keyFile, this.masterSecret, { encoding: 'utf8', mode: 0o600 });
      }
    }

    await this.rebuildIndex();
  }

  async ensureUserDirs(userDir) {
    const root = path.join(this.config.usersRootDir, userDir);
    await fs.mkdir(path.join(root, 'notes'), { recursive: true });
    await fs.mkdir(path.join(root, 'files'), { recursive: true });
    return root;
  }

  /**
   * 写入人类可读的《目录对照表.txt》，方便管理员在极空间 App 直接辨认每个目录归属
   */
  async syncDirectoryReadme(users) {
    const lines = [
      '# ZDrop 极空间用户目录对照表（由系统自动维护，请勿手动修改）',
      `# 更新时间: ${new Date().toISOString()}`,
      '',
      ...users.map((u) => `${u.dir.padEnd(18, ' ')} => ${u.name} (${u.role === 'admin' ? '管理员' : '家庭成员'})`)
    ];
    await fs.writeFile(path.join(this.config.usersRootDir, '目录对照表.txt'), lines.join('\n') + '\n', 'utf8');
  }

  /**
   * 严格路径防穿越解析：仅允许访问本用户目录或 shared 目录
   */
  resolveScopedPath(userDir, relPath) {
    const normalized = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const allowedPrefix1 = `users/${userDir}/`;
    const allowedPrefix2 = 'shared/';
    if (!normalized.startsWith(allowedPrefix1) && !normalized.startsWith(allowedPrefix2)) {
      const err = new Error('Forbidden: path outside user scope');
      err.statusCode = 403;
      throw err;
    }
    const abs = path.resolve(this.config.dataDir, normalized);
    const dataRoot = path.resolve(this.config.dataDir) + path.sep;
    if (!abs.startsWith(dataRoot)) {
      const err = new Error('Forbidden: path traversal detected');
      err.statusCode = 403;
      throw err;
    }
    return { abs, rel: normalized };
  }

  /**
   * 检查物理盘真实剩余空间（无虚拟配额，只守物理盘低空间红线）
   */
  async getDiskStatus() {
    try {
      const st = await fs.statfs(this.config.dataDir);
      const freeBytes = Number(st.bavail) * Number(st.bsize);
      const totalBytes = Number(st.blocks) * Number(st.bsize);
      return {
        freeBytes,
        totalBytes,
        usedBytes: Math.max(0, totalBytes - freeBytes),
        lowSpace: freeBytes < this.config.minFreeBytes,
        minFreeBytes: this.config.minFreeBytes
      };
    } catch {
      return { freeBytes: -1, totalBytes: -1, usedBytes: -1, lowSpace: false, minFreeBytes: this.config.minFreeBytes };
    }
  }

  async getUserUsedBytes(userDir) {
    return calcDirSize(path.join(this.config.usersRootDir, userDir));
  }

  async assertEnoughDiskSpace(incomingBytes = 0) {
    const disk = await this.getDiskStatus();
    if (disk.freeBytes >= 0 && disk.freeBytes - incomingBytes < this.config.minFreeBytes) {
      const err = new Error('极空间物理磁盘剩余空间低于安全预警线，已暂停写入');
      err.statusCode = 507;
      throw err;
    }
  }

  /**
   * 扫描全部 .md 重建内存索引
   */
  async rebuildIndex() {
    this.notesByPath.clear();
    const scanNotesDir = async (baseDir, relPrefix) => {
      try {
        const months = await fs.readdir(baseDir, { withFileTypes: true });
        for (const m of months) {
          if (!m.isDirectory()) continue;
          const mDir = path.join(baseDir, m.name);
          const files = await fs.readdir(mDir, { withFileTypes: true });
          for (const f of files) {
            if (!f.isFile() || !f.name.endsWith('.md')) continue;
            const full = path.join(mDir, f.name);
            const rel = `${relPrefix}/notes/${m.name}/${f.name}`;
            const raw = await fs.readFile(full, 'utf8');
            this.notesByPath.set(rel, parseNoteMarkdown(raw, rel));
          }
        }
      } catch {
        // 忽略不存在目录
      }
    };

    await scanNotesDir(path.join(this.config.sharedDir, 'notes'), 'shared');
    try {
      const userDirs = await fs.readdir(this.config.usersRootDir, { withFileTypes: true });
      for (const u of userDirs) {
        if (!u.isDirectory()) continue;
        await scanNotesDir(path.join(this.config.usersRootDir, u.name, 'notes'), `users/${u.name}`);
      }
    } catch {
      // ignore
    }
  }

  /**
   * 保存附件文件到极空间目录
   */
  async saveAttachment(userDir, space, originalName, mime, buffer) {
    await this.assertEnoughDiskSpace(buffer.length);
    const now = new Date();
    const month = getMonthFolder(now);
    const safeName = sanitizeFilename(originalName);
    const storedName = `${getTimeStamp(now)}_${randomHex(2)}_${safeName}`;
    const prefix = space === 'shared' ? 'shared' : `users/${userDir}`;
    const relPath = `${prefix}/files/${month}/${storedName}`;
    const absPath = path.resolve(this.config.dataDir, relPath);

    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, buffer);

    return {
      name: safeName,
      size: buffer.length,
      mime: mime || 'application/octet-stream',
      path: relPath
    };
  }

  /**
   * 创建新记录（单条独立 .md 文件，零并发冲突）
   */
  async createNote({ user, space = 'private', content = '', device = 'Desktop', type, pinned = false, noAI = false, attachments = [] }) {
    await this.assertEnoughDiskSpace(Buffer.byteLength(content, 'utf8') + 4096);
    const now = new Date();
    const month = getMonthFolder(now);
    const stamp = getTimeStamp(now);
    const id = `${stamp}_${user.dir}_${randomHex(2)}`;
    const prefix = space === 'shared' ? 'shared' : `users/${user.dir}`;
    const relMdPath = `${prefix}/notes/${month}/${id}.md`;
    const absMdPath = path.resolve(this.config.dataDir, relMdPath);

    let inferredType = type;
    if (!inferredType) {
      if (attachments.length > 0) {
        inferredType = (attachments[0].mime || '').startsWith('image/') ? 'image' : 'file';
      } else if (/^- \[[ xX]\] /m.test(content)) {
        inferredType = 'todo';
      } else {
        inferredType = 'text';
      }
    }

    const note = {
      id,
      time: now.toISOString(),
      author: user.name,
      authorDir: user.dir,
      device,
      space,
      type: inferredType,
      pinned: Boolean(pinned),
      noAI: Boolean(noAI),
      tags: extractTagsFromContent(content),
      aiSummary: '',
      attachments,
      content,
      mdPath: relMdPath
    };

    await fs.mkdir(path.dirname(absMdPath), { recursive: true });
    await fs.writeFile(absMdPath, serializeNoteMarkdown(note), 'utf8');
    this.notesByPath.set(relMdPath, note);
    return note;
  }

  /**
   * 更新已有记录（如二次编辑、勾选待办、置顶、AI 回写摘要标签）
   */
  async updateNote(userDir, noteId, patch) {
    const existing = this.findNoteForUser(userDir, noteId);
    if (!existing) return null;

    const updated = {
      ...existing,
      updatedAt: new Date().toISOString(),
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.pinned !== undefined ? { pinned: Boolean(patch.pinned) } : {}),
      ...(patch.noAI !== undefined ? { noAI: Boolean(patch.noAI) } : {}),
      ...(patch.aiSummary !== undefined ? { aiSummary: patch.aiSummary } : {}),
      ...(patch.tags !== undefined
        ? { tags: [...new Set(patch.tags)] }
        : patch.content !== undefined
          ? { tags: [...new Set([...existing.tags, ...extractTagsFromContent(patch.content)])] }
          : {})
    };

    const { abs } = this.resolveScopedPath(userDir, existing.mdPath);
    await fs.writeFile(abs, serializeNoteMarkdown(updated), 'utf8');
    this.notesByPath.set(existing.mdPath, updated);
    return updated;
  }

  async deleteNote(userDir, noteId, { deleteFiles = false } = {}) {
    const existing = this.findNoteForUser(userDir, noteId);
    if (!existing) return false;
    const { abs } = this.resolveScopedPath(userDir, existing.mdPath);
    await fs.rm(abs, { force: true });
    this.notesByPath.delete(existing.mdPath);

    if (deleteFiles && Array.isArray(existing.attachments)) {
      for (const att of existing.attachments) {
        if (!att?.path) continue;
        try {
          const { abs: attAbs } = this.resolveScopedPath(userDir, att.path);
          await fs.rm(attAbs, { force: true });
        } catch {
          // 忽略已手动删除或不可访问的附件
        }
      }
    }
    return true;
  }

  /**
   * 中断分片上传时清理临时分片目录
   */
  async abortChunkUpload(userDir, uploadId) {
    const safeId = sanitizeFilename(uploadId);
    const tmpDir = path.join(this.config.systemDir, 'uploads', safeId);
    const metaPath = path.join(tmpDir, 'meta.json');
    try {
      const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
      if (meta.userDir !== userDir) return false;
    } catch {
      return false;
    }
    await fs.rm(tmpDir, { recursive: true, force: true });
    return true;
  }

  findNoteForUser(userDir, noteId) {
    const p1 = `users/${userDir}/`;
    for (const [rel, note] of this.notesByPath.entries()) {
      if (note.id === noteId && (rel.startsWith(p1) || rel.startsWith('shared/'))) {
        return note;
      }
    }
    return null;
  }

  /**
   * 查询当前用户可见的记录（严格隔离）
   */
  listNotes(userDir, { space = 'private', type, tag, pinned, q, includeShared = false } = {}) {
    const userPrefix = `users/${userDir}/`;
    const query = String(q || '').trim().toLowerCase();
    const results = [];

    for (const [rel, note] of this.notesByPath.entries()) {
      const inPrivate = rel.startsWith(userPrefix);
      const inShared = rel.startsWith('shared/');

      if (includeShared) {
        if (!inPrivate && !inShared) continue;
      } else if (space === 'shared') {
        if (!inShared) continue;
      } else {
        if (!inPrivate) continue;
      }

      if (type && type !== 'all' && note.type !== type) continue;
      if (pinned === 'true' || pinned === true) {
        if (!note.pinned) continue;
      }
      if (tag && !(note.tags || []).includes(tag)) continue;

      if (query) {
        const hay = [
          note.content,
          note.aiSummary,
          (note.tags || []).join(' '),
          (note.attachments || []).map((a) => a.name).join(' ')
        ]
          .join('\n')
          .toLowerCase();
        if (!hay.includes(query)) continue;
      }

      results.push(note);
    }

    results.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return results;
  }

  /**
   * 增量拉取（供客户端断线重连后拉取 since 之后变更的记录）
   */
  listNotesSince(userDir, sinceIso, { space = 'private', includeShared = false } = {}) {
    const all = this.listNotes(userDir, { space, includeShared });
    if (!sinceIso) return all;
    return all.filter((n) => (n.updatedAt || n.time) > sinceIso);
  }

  /**
   * 统计当前空间的全部标签与出现次数
   */
  listTags(userDir, { space = 'private' } = {}) {
    const notes = this.listNotes(userDir, { space });
    const map = new Map();
    for (const n of notes) {
      for (const t of n.tags || []) {
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return [...map.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }

  /**
   * 大文件分片上传：初始化会话
   */
  async initChunkUpload({ userDir, space, filename, mime, totalSize, totalChunks }) {
    await this.assertEnoughDiskSpace(Number(totalSize) || 0);
    const uploadId = `up_${randomHex(6)}`;
    const tmpDir = path.join(this.config.systemDir, 'uploads', uploadId);
    await fs.mkdir(tmpDir, { recursive: true });
    const meta = {
      uploadId,
      userDir,
      space: space === 'shared' ? 'shared' : 'private',
      filename: sanitizeFilename(filename),
      mime: mime || 'application/octet-stream',
      totalSize: Number(totalSize) || 0,
      totalChunks: Number(totalChunks) || 1,
      receivedChunks: [],
      createdAt: new Date().toISOString()
    };
    await fs.writeFile(path.join(tmpDir, 'meta.json'), JSON.stringify(meta), 'utf8');
    return meta;
  }

  /**
   * 写入单个分片（直接落盘，不占 Z2Pro 内存）
   */
  async writeUploadChunk(userDir, uploadId, chunkIndex, buffer) {
    const safeId = sanitizeFilename(uploadId);
    const tmpDir = path.join(this.config.systemDir, 'uploads', safeId);
    const metaPath = path.join(tmpDir, 'meta.json');
    let meta;
    try {
      meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    } catch {
      const err = new Error('上传会话不存在或已过期');
      err.statusCode = 404;
      throw err;
    }
    if (meta.userDir !== userDir) {
      const err = new Error('无权操作他人的上传会话');
      err.statusCode = 403;
      throw err;
    }
    const idx = Number(chunkIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= meta.totalChunks) {
      const err = new Error('无效的分片序号');
      err.statusCode = 400;
      throw err;
    }
    await fs.writeFile(path.join(tmpDir, `chunk_${idx}`), buffer);
    if (!meta.receivedChunks.includes(idx)) {
      meta.receivedChunks.push(idx);
      meta.receivedChunks.sort((a, b) => a - b);
      await fs.writeFile(metaPath, JSON.stringify(meta), 'utf8');
    }
    return { uploadId: safeId, chunkIndex: idx, receivedCount: meta.receivedChunks.length, totalChunks: meta.totalChunks };
  }

  /**
   * 合并所有分片到极空间目标目录并清理临时分片
   */
  async completeChunkUpload(userDir, uploadId) {
    const safeId = sanitizeFilename(uploadId);
    const tmpDir = path.join(this.config.systemDir, 'uploads', safeId);
    const metaPath = path.join(tmpDir, 'meta.json');
    let meta;
    try {
      meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    } catch {
      const err = new Error('上传会话不存在或已过期');
      err.statusCode = 404;
      throw err;
    }
    if (meta.userDir !== userDir) {
      const err = new Error('无权操作他人的上传会话');
      err.statusCode = 403;
      throw err;
    }
    if (meta.receivedChunks.length < meta.totalChunks) {
      const err = new Error(`分片不完整：已收到 ${meta.receivedChunks.length}/${meta.totalChunks}`);
      err.statusCode = 400;
      throw err;
    }

    const now = new Date();
    const month = getMonthFolder(now);
    const storedName = `${getTimeStamp(now)}_${randomHex(2)}_${meta.filename}`;
    const prefix = meta.space === 'shared' ? 'shared' : `users/${userDir}`;
    const relPath = `${prefix}/files/${month}/${storedName}`;
    const absPath = path.resolve(this.config.dataDir, relPath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });

    const outHandle = await fs.open(absPath, 'w');
    let totalBytes = 0;
    try {
      for (let i = 0; i < meta.totalChunks; i++) {
        const chunkBuf = await fs.readFile(path.join(tmpDir, `chunk_${i}`));
        await outHandle.write(chunkBuf);
        totalBytes += chunkBuf.length;
      }
    } finally {
      await outHandle.close();
    }

    await fs.rm(tmpDir, { recursive: true, force: true });
    return {
      space: meta.space,
      attachment: {
        name: meta.filename,
        size: totalBytes,
        mime: meta.mime,
        path: relPath
      }
    };
  }
}
