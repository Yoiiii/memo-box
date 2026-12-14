import fs from 'node:fs/promises';
import path from 'node:path';
import { decryptSecret, encryptSecret, randomHex } from './crypto.js';

function maskApiKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

export class AIGateway {
  constructor(config, storage, fetchImpl = globalThis.fetch) {
    this.config = config;
    this.storage = storage;
    this.fetch = fetchImpl;
    this.providersFile = path.join(config.systemDir, 'ai_providers.json');
    this.providers = [];
    this.activeProviderId = null;
    this.autoFallback = true;
    this.autoEnrich = false; // 默认关闭自动解析，待用户配置好模型后按需开启
  }

  async init() {
    try {
      const raw = await fs.readFile(this.providersFile, 'utf8');
      const parsed = JSON.parse(raw);
      this.providers = Array.isArray(parsed.providers) ? parsed.providers : [];
      this.activeProviderId = parsed.activeProviderId || null;
      this.autoFallback = parsed.autoFallback !== false;
      this.autoEnrich = Boolean(parsed.autoEnrich);
    } catch {
      this.providers = [];
    }
  }

  async persist() {
    await fs.writeFile(
      this.providersFile,
      JSON.stringify(
        {
          activeProviderId: this.activeProviderId,
          autoFallback: this.autoFallback,
          autoEnrich: this.autoEnrich,
          providers: this.providers
        },
        null,
        2
      ),
      { encoding: 'utf8', mode: 0o600 }
    );
  }

  /**
   * 添加新的大模型 API 渠道（API Key 使用 AES-256-GCM 加密存储）
   */
  async addProvider({ name, baseUrl, apiKey, model, capabilities = ['text'], priority = 10, enabled = true }) {
    if (!name || !baseUrl || !apiKey || !model) {
      const err = new Error('模型名称、Base URL、API Key 和 Model ID 均为必填项');
      err.statusCode = 400;
      throw err;
    }
    const provider = {
      id: `llm_${randomHex(5)}`,
      name: String(name).trim(),
      baseUrl: String(baseUrl).trim().replace(/\/+$/, ''),
      apiKeyEncrypted: encryptSecret(String(apiKey).trim(), this.storage.masterSecret),
      apiKeyHint: maskApiKey(String(apiKey).trim()),
      model: String(model).trim(),
      capabilities: Array.isArray(capabilities) ? capabilities : ['text'],
      priority: Number(priority) || 10,
      enabled: Boolean(enabled),
      lastError: '',
      lastErrorAt: null,
      cooldownUntil: 0,
      createdAt: new Date().toISOString()
    };

    this.providers.push(provider);
    if (!this.activeProviderId && provider.enabled) {
      this.activeProviderId = provider.id;
    }
    await this.persist();
    return this.toPublicProvider(provider);
  }

  async updateProvider(id, patch) {
    const p = this.providers.find((x) => x.id === id);
    if (!p) return null;
    if (patch.name !== undefined) p.name = String(patch.name).trim();
    if (patch.baseUrl !== undefined) p.baseUrl = String(patch.baseUrl).trim().replace(/\/+$/, '');
    if (patch.model !== undefined) p.model = String(patch.model).trim();
    if (patch.capabilities !== undefined) p.capabilities = patch.capabilities;
    if (patch.priority !== undefined) p.priority = Number(patch.priority);
    if (patch.enabled !== undefined) p.enabled = Boolean(patch.enabled);
    if (patch.apiKey) {
      p.apiKeyEncrypted = encryptSecret(String(patch.apiKey).trim(), this.storage.masterSecret);
      p.apiKeyHint = maskApiKey(String(patch.apiKey).trim());
    }
    p.cooldownUntil = 0;
    p.lastError = '';
    await this.persist();
    return this.toPublicProvider(p);
  }

  async deleteProvider(id) {
    const before = this.providers.length;
    this.providers = this.providers.filter((x) => x.id !== id);
    if (this.activeProviderId === id) {
      const next = this.providers.find((x) => x.enabled);
      this.activeProviderId = next ? next.id : null;
    }
    if (this.providers.length !== before) {
      await this.persist();
      return true;
    }
    return false;
  }

  /**
   * 管理员手动一键切换当前默认主模型
   */
  async setSettings({ activeProviderId, autoFallback, autoEnrich }) {
    if (activeProviderId !== undefined) {
      const target = this.providers.find((x) => x.id === activeProviderId);
      if (!target) {
        const err = new Error('指定的模型渠道不存在');
        err.statusCode = 404;
        throw err;
      }
      target.enabled = true;
      target.cooldownUntil = 0;
      this.activeProviderId = activeProviderId;
    }
    if (autoFallback !== undefined) this.autoFallback = Boolean(autoFallback);
    if (autoEnrich !== undefined) this.autoEnrich = Boolean(autoEnrich);
    await this.persist();
    return this.getPublicState();
  }

  getPublicState() {
    return {
      activeProviderId: this.activeProviderId,
      autoFallback: this.autoFallback,
      autoEnrich: this.autoEnrich,
      providers: this.providers
        .slice()
        .sort((a, b) => a.priority - b.priority)
        .map((p) => this.toPublicProvider(p))
    };
  }

  toPublicProvider(p) {
    return {
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      apiKeyHint: p.apiKeyHint,
      model: p.model,
      capabilities: p.capabilities,
      priority: p.priority,
      enabled: p.enabled,
      isActive: p.id === this.activeProviderId,
      inCooldown: p.cooldownUntil > Date.now(),
      lastError: p.lastError,
      lastErrorAt: p.lastErrorAt
    };
  }

  /**
   * 按「当前主模型 -> 未冷却的备用模型（按优先级） -> 其余备用模型」构建候选调用链
   */
  _buildCandidateChain(requiredCapability = 'text', preferredProviderId = null) {
    const enabled = this.providers.filter(
      (p) => p.enabled && (!requiredCapability || p.capabilities.includes(requiredCapability))
    );
    if (enabled.length === 0) return [];

    const primaryId = preferredProviderId || this.activeProviderId;
    const primary = enabled.find((p) => p.id === primaryId);
    const others = enabled
      .filter((p) => p.id !== primaryId)
      .sort((a, b) => {
        const aCool = a.cooldownUntil > Date.now() ? 1 : 0;
        const bCool = b.cooldownUntil > Date.now() ? 1 : 0;
        if (aCool !== bCool) return aCool - bCool;
        return a.priority - b.priority;
      });

    const ordered = primary ? [primary, ...others] : others;
    return this.autoFallback ? ordered : ordered.slice(0, 1);
  }

  /**
   * 底层调用 OpenAI 兼容 /chat/completions 接口
   */
  async _callProvider(provider, messages, { temperature = 0.3, timeoutMs = 25000 } = {}) {
    const apiKey = decryptSecret(provider.apiKeyEncrypted, this.storage.masterSecret);
    const url = provider.baseUrl.endsWith('/chat/completions')
      ? provider.baseUrl
      : `${provider.baseUrl}/chat/completions`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await this.fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: provider.model,
          messages,
          temperature
        }),
        signal: controller.signal
      });

      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => '');
        const err = new Error(`HTTP ${resp.status}: ${bodyText.slice(0, 200)}`);
        err.httpStatus = resp.status;
        throw err;
      }

      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        throw new Error('模型返回格式异常，缺少 choices[0].message.content');
      }
      return { content: content.trim(), usage: data.usage || null };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 带限额/异常自动故障转移（Auto-Fallback）的统一对话入口
   */
  async chat(messages, { capability = 'text', preferredProviderId = null, temperature = 0.3 } = {}) {
    const chain = this._buildCandidateChain(capability, preferredProviderId);
    if (chain.length === 0) {
      const err = new Error('尚未配置可用的大模型 API，请先在管理员设置中添加');
      err.statusCode = 503;
      throw err;
    }

    const errors = [];
    for (let i = 0; i < chain.length; i++) {
      const provider = chain[i];
      try {
        const result = await this._callProvider(provider, messages, { temperature });
        // 调用成功，清除旧错误
        if (provider.lastError) {
          provider.lastError = '';
          provider.cooldownUntil = 0;
          await this.persist();
        }
        return {
          ...result,
          usedProvider: this.toPublicProvider(provider),
          fallbackOccurred: i > 0,
          failedProviders: errors
        };
      } catch (err) {
        const reason = err.name === 'AbortError' ? '请求超时' : err.message;
        provider.lastError = reason;
        provider.lastErrorAt = new Date().toISOString();
        // 遇到 429 限额 / 402 余额不足 / 5xx 服务端异常时冷却 5 分钟
        if (err.httpStatus === 429 || err.httpStatus === 402 || (err.httpStatus >= 500 && err.httpStatus < 600)) {
          provider.cooldownUntil = Date.now() + 5 * 60 * 1000;
        }
        errors.push({ id: provider.id, name: provider.name, error: reason });
        await this.persist();
      }
    }

    const finalErr = new Error(`所有可用大模型均调用失败: ${errors.map((e) => `${e.name}(${e.error})`).join('; ')}`);
    finalErr.statusCode = 502;
    throw finalErr;
  }

  /**
   * 测试指定模型连通性与延迟
   */
  async testProvider(id) {
    const provider = this.providers.find((x) => x.id === id);
    if (!provider) {
      const err = new Error('模型渠道不存在');
      err.statusCode = 404;
      throw err;
    }
    const start = Date.now();
    const res = await this._callProvider(
      provider,
      [{ role: 'user', content: '请只回复 OK' }],
      { temperature: 0, timeoutMs: 15000 }
    );
    provider.lastError = '';
    provider.cooldownUntil = 0;
    await this.persist();
    return {
      ok: true,
      latencyMs: Date.now() - start,
      reply: res.content,
      provider: this.toPublicProvider(provider)
    };
  }

  /**
   * 针对单条笔记自动生成摘要与建议标签（绝密 noAI 笔记严格跳过）
   */
  async enrichNote(userDir, noteId) {
    const note = this.storage.findNoteForUser(userDir, noteId);
    if (!note) return null;
    if (note.noAI) {
      const err = new Error('该记录已开启「禁止 AI 读取」隐私保护，已拒绝发送至外部大模型');
      err.statusCode = 403;
      throw err;
    }

    const prompt = [
      {
        role: 'system',
        content:
          '你是个人笔记整理助手。请对用户发来的碎片记录输出 JSON（不要包含 markdown 代码块），格式为 {"summary":"不超过40字的一句话摘要","tags":["标签1","标签2"]}，最多3个中文标签。'
      },
      {
        role: 'user',
        content: `记录正文：${note.content || '(无正文)'}\n附件：${(note.attachments || []).map((a) => a.name).join(', ') || '无'}`
      }
    ];

    const res = await this.chat(prompt, { temperature: 0.2 });
    let summary = res.content;
    let tags = [];
    try {
      const cleaned = res.content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.summary) summary = String(parsed.summary).slice(0, 80);
      if (Array.isArray(parsed.tags)) tags = parsed.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean);
    } catch {
      summary = res.content.slice(0, 80);
    }

    const updated = await this.storage.updateNote(userDir, noteId, {
      aiSummary: summary,
      tags: [...(note.tags || []), ...tags]
    });
    return { note: updated, usedProvider: res.usedProvider, fallbackOccurred: res.fallbackOccurred };
  }

  /**
   * 多模态图片/发票 OCR 识图与自动整理（读取极空间原图转 base64，调用带 vision 能力的模型，严格尊重 noAI 隐私红线）
   */
  async analyzeImageNote(userDir, noteId, { prompt = '', preferredProviderId = null } = {}) {
    const note = this.storage.findNoteForUser(userDir, noteId);
    if (!note) return null;
    if (note.noAI) {
      const err = new Error('该记录已开启「禁止 AI 读取」隐私保护，已拒绝发送至外部大模型');
      err.statusCode = 403;
      throw err;
    }

    const imgAttach = (note.attachments || []).find((a) => (a.mime || '').startsWith('image/'));
    if (!imgAttach) {
      const err = new Error('该记录不包含可识别的图片附件');
      err.statusCode = 400;
      throw err;
    }

    const { abs } = this.storage.resolveScopedPath(userDir, imgAttach.path);
    const imgBuf = await fs.readFile(abs);
    if (imgBuf.length > 15 * 1024 * 1024) {
      const err = new Error('图片超过 15MB，暂不支持直接多模态识图');
      err.statusCode = 413;
      throw err;
    }
    const dataUrl = `data:${imgAttach.mime};base64,${imgBuf.toString('base64')}`;

    const instruction =
      prompt ||
      '请识别这张图片中的关键文字、金额、日期或主要画面信息，并用 JSON（不要包含 markdown 代码块）输出：{"summary":"简明识别结果与摘要","tags":["标签1","标签2"]}';

    const res = await this.chat(
      [
        {
          role: 'user',
          content: [
            { type: 'text', text: instruction },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ],
      { capability: 'vision', preferredProviderId, temperature: 0.2 }
    );

    let summary = res.content;
    let tags = [];
    try {
      const cleaned = res.content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.summary) summary = String(parsed.summary).slice(0, 200);
      if (Array.isArray(parsed.tags)) tags = parsed.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean);
    } catch {
      summary = res.content.slice(0, 200);
    }

    const updated = await this.storage.updateNote(userDir, noteId, {
      aiSummary: summary,
      tags: [...(note.tags || []), ...tags]
    });
    return { note: updated, usedProvider: res.usedProvider, fallbackOccurred: res.fallbackOccurred };
  }

  /**
   * @AI 私有 RAG 问答（严格隔离在当前用户目录 + 可选家庭共享目录，且跳过所有 noAI 绝密笔记）
   */
  async askPersonalAssistant(userDir, question, { includeShared = true, preferredProviderId = null } = {}) {
    const allNotes = this.storage
      .listNotes(userDir, { includeShared })
      .filter((n) => !n.noAI);

    // 轻量关键词相关性打分，选出 Top 12 相关记录作为上下文
    const tokens = String(question || '')
      .toLowerCase()
      .split(/[\s,，。？！?!、]+/)
      .filter((t) => t.length >= 1);

    const scored = allNotes
      .map((n) => {
        const text = `${n.content} ${n.aiSummary} ${(n.tags || []).join(' ')} ${(n.attachments || []).map((a) => a.name).join(' ')}`.toLowerCase();
        let score = 0;
        for (const tok of tokens) {
          if (text.includes(tok)) score += tok.length;
        }
        return { note: n, score };
      })
      .sort((a, b) => b.score - a.score || (b.note.time > a.note.time ? 1 : -1))
      .slice(0, 12);

    const contextBlock = scored.length
      ? scored
          .map(
            ({ note }, idx) =>
              `[${idx + 1}] (${note.time} | ${note.space === 'shared' ? '家庭共享' : '私密'} | 标签:${(note.tags || []).join(',') || '无'})\n正文: ${note.content}\n附件: ${(note.attachments || []).map((a) => a.name).join(', ') || '无'}`
          )
          .join('\n\n')
      : '(当前空间暂无可供检索的记录)';

    const res = await this.chat(
      [
        {
          role: 'system',
          content:
            '你是 ZDrop 私人极空间 AI 助手。请严格基于下方提供的用户历史记录回答问题；如果记录中没有相关信息，请如实说明，不要编造。回答尽量简洁清晰。'
        },
        {
          role: 'user',
          content: `【用户历史记录片段】\n${contextBlock}\n\n【用户提问】\n${question}`
        }
      ],
      { preferredProviderId, temperature: 0.3 }
    );

    return {
      answer: res.content,
      citations: scored.map((s) => ({ id: s.note.id, time: s.note.time, mdPath: s.note.mdPath })),
      usedProvider: res.usedProvider,
      fallbackOccurred: res.fallbackOccurred
    };
  }
}
