const CHUNK_THRESHOLD = 2 * 1024 * 1024; // 2MB 以上自动走 1MB 分片上传（外网/Cloudflare 更稳）
const CHUNK_SIZE = 1 * 1024 * 1024; // 每片 1MB，进度条平滑更新不易超时

export class ZDropClient {
  constructor(config = {}) {
    this.serverUrl = (config.serverUrl || 'http://127.0.0.1:8787').replace(/\/+$/, '');
    this.clientSecret = config.clientSecret || '';
    this.token = config.token || '';
    this.deviceName = config.deviceName || 'Windows Desktop';
  }

  updateConfig(next) {
    if (next.serverUrl !== undefined) this.serverUrl = String(next.serverUrl || '').trim().replace(/\/+$/, '');
    if (next.clientSecret !== undefined) this.clientSecret = next.clientSecret || '';
    if (next.token !== undefined) this.token = next.token || '';
    if (next.deviceName !== undefined) this.deviceName = next.deviceName || 'Windows Desktop';
  }

  headers(extra = {}) {
    const h = { ...extra };
    if (this.clientSecret) h['X-ZDrop-Client-Secret'] = this.clientSecret;
    if (this.token) h['Authorization'] = `Bearer ${this.token}`;
    return h;
  }

  async request(method, path, { body, rawBody, headers = {}, signal } = {}) {
    const url = `${this.serverUrl}${path}`;
    const h = this.headers(headers);
    let payload = rawBody;
    if (body !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(url, { method, headers: h, body: payload, signal });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      const msg =
        data?.error ||
        (res.status === 404
          ? '服务端返回 404（请检查服务端地址或客户端隐身密钥 ZDROP_CLIENT_SECRET 是否一致）'
          : `请求失败 (${res.status})`);
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---- 公开与鉴权 ----
  async probeHealth(urlOverride, timeoutMs = 1800) {
    const target = (urlOverride || this.serverUrl || '').trim().replace(/\/+$/, '');
    if (!target) throw new Error('地址为空');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${target}/api/health`, {
        method: 'GET',
        headers: this.clientSecret ? { 'X-ZDrop-Client-Secret': this.clientSecret } : {},
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  health() {
    return this.request('GET', '/api/health');
  }

  setupAdmin({ name, dir, password }) {
    return this.request('POST', '/api/setup', {
      body: { name, dir, password, deviceName: this.deviceName }
    });
  }

  login({ account, password }) {
    return this.request('POST', '/api/auth/login', {
      body: { account, password, deviceName: this.deviceName }
    });
  }

  joinWithInvite({ code, name, customDir, password }) {
    return this.request('POST', '/api/auth/join', {
      body: { code, name, customDir, password, deviceName: this.deviceName }
    });
  }

  getMe() {
    return this.request('GET', '/api/me');
  }

  updateProfile(patch) {
    return this.request('PATCH', '/api/me', { body: patch });
  }

  // ---- 笔记与标签 ----
  getNotes({ space = 'private', type, tag, pinned, q } = {}) {
    const qs = new URLSearchParams({ space });
    if (type && type !== 'all') qs.set('type', type);
    if (tag) qs.set('tag', tag);
    if (pinned) qs.set('pinned', 'true');
    if (q) qs.set('q', q);
    return this.request('GET', `/api/notes?${qs.toString()}`);
  }

  getTags(space = 'private') {
    return this.request('GET', `/api/tags?space=${encodeURIComponent(space)}`);
  }

  createNote(payload) {
    return this.request('POST', '/api/notes', {
      body: { ...payload, device: this.deviceName }
    });
  }

  updateNote(id, patch) {
    return this.request('PATCH', `/api/notes/${encodeURIComponent(id)}`, { body: patch });
  }

  deleteNote(id, { deleteFiles = false } = {}) {
    return this.request(
      'DELETE',
      `/api/notes/${encodeURIComponent(id)}?deleteFiles=${deleteFiles ? 'true' : 'false'}`
    );
  }

  // ---- 文件直传与大文件自动分片上传（支持 AbortSignal 实时中断） ----
  async uploadFile(file, { space = 'private', content = '', noAI = false, onProgress, signal } = {}) {
    if (signal?.aborted) {
      const err = new Error('上传已中断');
      err.name = 'AbortError';
      throw err;
    }

    if (file.size <= CHUNK_THRESHOLD) {
      if (onProgress) onProgress(30);
      const buf = await file.arrayBuffer();
      const res = await this.request('POST', '/api/files', {
        rawBody: buf,
        signal,
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Filename': encodeURIComponent(file.name),
          'X-Space': space,
          'X-Device': encodeURIComponent(this.deviceName),
          'X-Note-Content': encodeURIComponent(content || ''),
          'X-No-AI': noAI ? 'true' : 'false'
        }
      });
      if (onProgress) onProgress(100);
      return res;
    }

    // 大文件 1MB 分片上传（带单片失败自动重试 1 次 + 实时中断清理）
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    if (onProgress) onProgress(5);
    const { upload } = await this.request('POST', '/api/uploads/init', {
      signal,
      body: {
        space,
        filename: file.name,
        mime: file.type || 'application/octet-stream',
        totalSize: file.size,
        totalChunks
      }
    });
    if (onProgress) onProgress(8);

    try {
      for (let i = 0; i < totalChunks; i++) {
        if (signal?.aborted) {
          const err = new Error('上传已中断');
          err.name = 'AbortError';
          throw err;
        }
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const sliceBuf = await file.slice(start, end).arrayBuffer();
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await this.request('PUT', `/api/uploads/${encodeURIComponent(upload.uploadId)}/${i}`, {
              rawBody: sliceBuf,
              signal,
              headers: { 'Content-Type': 'application/octet-stream' }
            });
            lastErr = null;
            break;
          } catch (err) {
            if (err.name === 'AbortError' || signal?.aborted) throw err;
            lastErr = err;
          }
        }
        if (lastErr) throw lastErr;
        if (onProgress) onProgress(Math.min(95, 8 + Math.round(((i + 1) / totalChunks) * 87)));
      }

      const done = await this.request('POST', `/api/uploads/${encodeURIComponent(upload.uploadId)}/complete`, {
        signal,
        body: { content, device: this.deviceName, noAI }
      });
      if (onProgress) onProgress(100);
      return done;
    } catch (err) {
      // 中断或失败时通知服务端清理临时分片
      this.request('DELETE', `/api/uploads/${encodeURIComponent(upload.uploadId)}`).catch(() => {});
      throw err;
    }
  }

  getFileUrl(relPath, { inline = true } = {}) {
    const base = `${this.serverUrl}/api/files/${encodeURIComponent(relPath)}`;
    const qs = new URLSearchParams();
    if (inline) qs.set('inline', '1');
    if (this.token) qs.set('token', this.token);
    return `${base}?${qs.toString()}`;
  }

  // ---- 多模型 AI 网关 ----
  getAiProviders() {
    return this.request('GET', '/api/ai/providers');
  }

  addAiProvider(payload) {
    return this.request('POST', '/api/ai/providers', { body: payload });
  }

  updateAiProvider(id, patch) {
    return this.request('PATCH', `/api/ai/providers/${encodeURIComponent(id)}`, { body: patch });
  }

  deleteAiProvider(id) {
    return this.request('DELETE', `/api/ai/providers/${encodeURIComponent(id)}`);
  }

  updateAiSettings(patch) {
    return this.request('PATCH', '/api/ai/settings', { body: patch });
  }

  testAiProvider(id) {
    return this.request('POST', `/api/ai/providers/${encodeURIComponent(id)}/test`);
  }

  enrichNote(id) {
    return this.request('POST', `/api/ai/notes/${encodeURIComponent(id)}/enrich`);
  }

  visionNote(id, prompt = '') {
    return this.request('POST', `/api/ai/notes/${encodeURIComponent(id)}/vision`, {
      body: prompt ? { prompt } : {}
    });
  }

  askAi(question, { includeShared = true, preferredProviderId = null } = {}) {
    return this.request('POST', '/api/ai/ask', {
      body: { question, includeShared, preferredProviderId }
    });
  }

  // ---- 家庭成员与管理员运维 ----
  getUsers() {
    return this.request('GET', '/api/users');
  }

  createInvite(type = 'new_member', targetUserId = null) {
    return this.request('POST', '/api/auth/invites', {
      body: targetUserId ? { type, targetUserId } : { type }
    });
  }

  deleteUser(userId, deleteFiles = false) {
    return this.request('DELETE', `/api/users/${encodeURIComponent(userId)}?deleteFiles=${deleteFiles ? 'true' : 'false'}`);
  }

  revokeDevice(userId, deviceId) {
    return this.request('DELETE', `/api/users/${encodeURIComponent(userId)}/devices/${encodeURIComponent(deviceId)}`);
  }

  reindex() {
    return this.request('POST', '/api/admin/reindex');
  }

  // ---- WebSocket 实时推送 ----
  createWebSocket({ onEvent, onStatus }) {
    let ws = null;
    let closed = false;
    let retryTimer = null;

    const connect = () => {
      if (closed || !this.token || !this.serverUrl) return;
      const wsBase = this.serverUrl.replace(/^http/i, 'ws');
      const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        onStatus?.('offline');
        retryTimer = setTimeout(connect, 4000);
        return;
      }

      ws.onopen = () => onStatus?.('online');
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          onEvent?.(msg);
        } catch {
          // ignore
        }
      };
      ws.onerror = () => onStatus?.('offline');
      ws.onclose = () => {
        onStatus?.('offline');
        if (!closed) {
          retryTimer = setTimeout(connect, 3500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    };
  }
}

export function formatBytes(bytes = 0) {
  if (!bytes || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return isToday
    ? `${pad(d.getHours())}:${pad(d.getMinutes())}`
    : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
