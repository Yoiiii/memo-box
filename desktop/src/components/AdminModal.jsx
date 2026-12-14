import React, { useEffect, useState } from 'react';
import {
  X,
  Bot,
  Users,
  HardDrive,
  Plus,
  Trash2,
  CheckCircle2,
  Zap,
  Copy,
  RefreshCw,
  Smartphone,
  ShieldAlert,
  Sparkles,
  Sun,
  Moon
} from 'lucide-react';
import { formatBytes } from '../api';
import { COLOR_THEMES } from '../themes';

const PRESETS = [
  {
    label: 'Gemini (OpenAI 兼容)',
    name: 'Gemini 2.5 Flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    capabilities: ['text', 'vision']
  },
  {
    label: 'DeepSeek',
    name: 'DeepSeek Chat',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    capabilities: ['text']
  },
  {
    label: '通义千问 Qwen',
    name: 'Qwen Plus',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    capabilities: ['text', 'vision']
  }
];

export default function AdminModal({
  client,
  me,
  initialTab = 'ai',
  colorMode,
  theme,
  connectionConfig,
  routeKind,
  onUpdateRoutes,
  onChangeColorMode,
  onChangeTheme,
  onAiStateChanged,
  onClose,
  onProfileUpdated
}) {
  const isAdmin = me?.user?.role === 'admin';
  const [tab, setTab] = useState(initialTab === 'family' && !isAdmin ? 'system' : initialTab);
  const [aiState, setAiState] = useState({ providers: [], activeProviderId: null, autoFallback: true, autoEnrich: false });
  const [users, setUsers] = useState([]);
  const [inviteInfo, setInviteInfo] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [testingId, setTestingId] = useState(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    baseUrl: '',
    apiKey: '',
    model: '',
    vision: true,
    priority: 10
  });

  const [nick, setNick] = useState(me?.user?.name || '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [localUrl, setLocalUrl] = useState(connectionConfig?.localUrl || '');
  const [remoteUrl, setRemoteUrl] = useState(connectionConfig?.remoteUrl || connectionConfig?.serverUrl || '');
  const [switchingRoute, setSwitchingRoute] = useState(false);
  const [autoLaunch, setAutoLaunch] = useState(false);

  useEffect(() => {
    window.zdrop?.getAutoLaunch?.().then((r) => setAutoLaunch(Boolean(r?.openAtLogin))).catch(() => {});
  }, []);

  const handleToggleAutoLaunch = async (checked) => {
    const res = await window.zdrop?.setAutoLaunch?.(checked);
    setAutoLaunch(Boolean(res?.openAtLogin));
    flash(res?.openAtLogin ? '已开启 Windows 开机自动启动' : '已关闭开机自动启动');
  };

  const handleSaveRoutes = async (e) => {
    e.preventDefault();
    if (!onUpdateRoutes) return;
    setSwitchingRoute(true);
    setError('');
    try {
      const res = await onUpdateRoutes({ localUrl, remoteUrl });
      flash(`已自动优选线路：${res.kind === 'local' ? '局域网高速直连' : '外网连接'} (${res.activeUrl})`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSwitchingRoute(false);
    }
  };

  const flash = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const syncAi = (next) => {
    setAiState(next);
    onAiStateChanged?.(next);
  };

  const loadAll = async () => {
    setError('');
    try {
      const aiData = await client.getAiProviders();
      syncAi(aiData);
      if (isAdmin) {
        const uData = await client.getUsers();
        setUsers(uData.users || []);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const applyPreset = (p) => {
    setForm((f) => ({
      ...f,
      name: p.name,
      baseUrl: p.baseUrl,
      model: p.model,
      vision: p.capabilities.includes('vision')
    }));
  };

  const handleAddProvider = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await client.addAiProvider({
        name: form.name.trim(),
        baseUrl: form.baseUrl.trim(),
        apiKey: form.apiKey.trim(),
        model: form.model.trim(),
        capabilities: form.vision ? ['text', 'vision'] : ['text'],
        priority: Number(form.priority) || 10,
        enabled: true
      });
      syncAi(res.state);
      setForm({ name: '', baseUrl: '', apiKey: '', model: '', vision: true, priority: 10 });
      setShowAddForm(false);
      flash('已添加大模型渠道（API Key 已 AES-256-GCM 加密存储）');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSetActive = async (id) => {
    try {
      const state = await client.updateAiSettings({ activeProviderId: id });
      syncAi(state);
      flash('已切换当前主模型');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleSetting = async (key, val) => {
    try {
      const state = await client.updateAiSettings({ [key]: val });
      syncAi(state);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleTestProvider = async (id) => {
    setTestingId(id);
    setError('');
    try {
      const res = await client.testAiProvider(id);
      if (res.ok) flash(`连通成功！延迟 ${res.latencyMs}ms · 回复：${res.reply}`);
      else setError(`测试失败：${res.error || '未知错误'}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteProvider = async (id) => {
    try {
      const res = await client.deleteAiProvider(id);
      syncAi(res.state);
      flash('已删除该模型渠道');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateInvite = async (type = 'new_member', targetUserId = null) => {
    setError('');
    try {
      const res = await client.createInvite(type, targetUserId);
      setInviteInfo(res.invite);
      flash('已生成 10 分钟一次性邀请码');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevokeDevice = async (userId, deviceId) => {
    try {
      await client.revokeDevice(userId, deviceId);
      await loadAll();
      flash('已将该设备踢下线');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (u) => {
    try {
      await client.deleteUser(u.id, false);
      await loadAll();
      flash(`已移除成员「${u.name}」（极空间 /users/${u.dir} 文件已安全保留）`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReindex = async () => {
    try {
      const res = await client.reindex();
      flash(`重建索引完成，共扫描 ${res.indexedCount} 条记录`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const patch = { name: nick.trim() };
      if (newPassword) {
        patch.oldPassword = oldPassword;
        patch.newPassword = newPassword;
      }
      const res = await client.updateProfile(patch);
      setOldPassword('');
      setNewPassword('');
      onProfileUpdated?.(res.user);
      flash('个人信息已更新');
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="ag-win rounded-2xl w-full max-w-2xl max-h-[86vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b ag-sidebar">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--theme-color)' }} />
            <span className="text-sm font-semibold text-main">拾光盒 · 管理与系统设置</span>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg ag-nav-item">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3 Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2 border-b ag-sidebar text-xs">
          <button
            onClick={() => setTab('ai')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              tab === 'ai' ? 'ag-nav-active' : 'ag-nav-item'
            }`}
          >
            <Bot className="w-3.5 h-3.5" /> 多模型 AI 池
          </button>
          {isAdmin && (
            <button
              onClick={() => setTab('family')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
                tab === 'family' ? 'ag-nav-active' : 'ag-nav-item'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> 家庭成员与邀请
            </button>
          )}
          <button
            onClick={() => setTab('system')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              tab === 'system' ? 'ag-nav-active' : 'ag-nav-item'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" /> 外观、账号与磁盘
          </button>
        </div>

        {/* Banners */}
        {(notice || error) && (
          <div className="px-5 pt-3 space-y-2">
            {notice && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-600 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}
            {error && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-600 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-xs">
          {tab === 'ai' && (
            <>
              <div className="ag-bubble rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-main">限额自动故障转移 (Auto-Fallback)</div>
                  <div className="text-[11px] text-muted mt-0.5">
                    主模型触发 429 限流 / 余额不足 / 超时时，自动按优先级切换至备用模型
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer text-sub shrink-0">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={aiState.autoFallback}
                    onChange={(e) => handleToggleSetting('autoFallback', e.target.checked)}
                    className="w-4 h-4"
                    style={{ accentColor: 'var(--theme-color)' }}
                  />
                  启用
                </label>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-medium text-main">已配置模型渠道 ({aiState.providers.length})</span>
                {isAdmin && (
                  <button
                    onClick={() => setShowAddForm((v) => !v)}
                    className="px-3 py-1.5 rounded-lg ag-send-btn text-xs flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加大模型 API
                  </button>
                )}
              </div>

              {showAddForm && isAdmin && (
                <form onSubmit={handleAddProvider} className="ag-bubble rounded-xl p-4 space-y-3" style={{ borderColor: 'var(--theme-border)' }}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted">快捷模板：</span>
                    {PRESETS.map((p) => (
                      <button
                        type="button"
                        key={p.label}
                        onClick={() => applyPreset(p)}
                        className="px-2 py-0.5 rounded-md ag-nav-item text-[11px]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="渠道名称，如 Gemini 主力"
                      className="rounded-lg ag-input px-3 py-2 text-xs"
                    />
                    <input
                      required
                      value={form.model}
                      onChange={(e) => setForm({ ...form, model: e.target.value })}
                      placeholder="Model ID，如 gemini-2.5-flash"
                      className="rounded-lg ag-input px-3 py-2 text-xs"
                    />
                  </div>
                  <input
                    required
                    value={form.baseUrl}
                    onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                    placeholder="Base URL（OpenAI 兼容），如 https://api.deepseek.com/v1"
                    className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                  />
                  <div className="grid grid-cols-3 gap-2.5">
                    <input
                      required
                      type="password"
                      value={form.apiKey}
                      onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                      placeholder="API Key (sk-...)"
                      className="col-span-2 rounded-lg ag-input px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      value={form.priority}
                      onChange={(e) => setForm({ ...form, priority: e.target.value })}
                      placeholder="优先级"
                      className="rounded-lg ag-input px-3 py-2 text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <label className="inline-flex items-center gap-1.5 text-sub cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.vision}
                        onChange={(e) => setForm({ ...form, vision: e.target.checked })}
                        style={{ accentColor: 'var(--theme-color)' }}
                      />
                      支持图片/发票多模态识图 (vision)
                    </label>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setShowAddForm(false)} className="px-3 py-1.5 rounded-lg ag-nav-item">
                        取消
                      </button>
                      <button type="submit" className="px-3.5 py-1.5 rounded-lg ag-send-btn font-medium">
                        加密保存
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {aiState.providers.length === 0 ? (
                  <div className="text-center py-8 text-muted ag-bubble rounded-xl">
                    暂未配置大模型 API，点击上方「添加大模型 API」即可开启 @AI 知识库问答与图片识图
                  </div>
                ) : (
                  aiState.providers.map((p) => {
                    const isActive = aiState.activeProviderId === p.id;
                    return (
                      <div
                        key={p.id}
                        className="ag-bubble rounded-xl p-3.5 flex items-center justify-between gap-3"
                        style={isActive ? { borderColor: 'var(--theme-border)' } : undefined}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-main truncate">{p.name}</span>
                            {isActive && (
                              <span
                                className="px-1.5 py-0.5 rounded-md text-[10px] font-medium"
                                style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}
                              >
                                当前主模型
                              </span>
                            )}
                            <span className="text-[10px] text-muted">优先级 {p.priority}</span>
                          </div>
                          <div className="text-[11px] text-muted truncate mt-0.5">
                            {p.model} · {p.baseUrl} · Key: {p.apiKeyMasked}
                          </div>
                        </div>
                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            {!isActive && (
                              <button onClick={() => handleSetActive(p.id)} className="px-2.5 py-1 rounded-lg ag-nav-active text-[11px]">
                                设为主模型
                              </button>
                            )}
                            <button
                              onClick={() => handleTestProvider(p.id)}
                              disabled={testingId === p.id}
                              className="px-2.5 py-1 rounded-lg ag-nav-item text-[11px] flex items-center gap-1"
                            >
                              <Zap className="w-3 h-3 text-amber-500" />
                              {testingId === p.id ? '测试中...' : '测速'}
                            </button>
                            <button
                              onClick={() => handleDeleteProvider(p.id)}
                              className="p-1.5 rounded-lg ag-nav-item hover:text-rose-500"
                              title="删除渠道"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'family' && isAdmin && (
            <>
              <div className="ag-bubble rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-main">邀请家人加入（零配额限制 · 自助建独立目录）</div>
                  <div className="text-[11px] text-muted mt-0.5">
                    生成 10 分钟一次性邀请码，家人在客户端输入后即可自助填昵称并生成独立个人空间
                  </div>
                </div>
                <button
                  onClick={() => handleCreateInvite('new_member')}
                  className="px-3 py-1.5 rounded-lg ag-send-btn text-xs font-medium shrink-0"
                >
                  生成一次性邀请码
                </button>
              </div>

              {inviteInfo && (
                <div className="ag-bubble rounded-xl p-4 flex items-center justify-between gap-3" style={{ borderColor: 'var(--theme-border)' }}>
                  <div>
                    <div className="text-[11px] text-muted">一次性邀请码（10 分钟内单次有效）</div>
                    <div className="text-xl font-bold tracking-[0.25em] text-main mt-1 font-mono">
                      {inviteInfo.code}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(inviteInfo.code);
                      flash('邀请码已复制到剪贴板');
                    }}
                    className="px-3 py-1.5 rounded-lg ag-nav-active flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" /> 复制
                  </button>
                </div>
              )}

              <div className="space-y-2">
                {users.map((u) => (
                  <div key={u.id} className="ag-bubble rounded-xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-main">{u.name}</span>
                          {u.role === 'admin' && (
                            <span
                              className="px-1.5 py-0.5 rounded-md text-[10px]"
                              style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}
                            >
                              管理员
                            </span>
                          )}
                          <span className="text-[11px] text-muted font-mono">/users/{u.dir}</span>
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          已占空间：{formatBytes(u.usedBytes)} · 已绑定设备 {u.devices?.length || 0} 台
                        </div>
                      </div>
                      {u.role !== 'admin' && (
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="px-2.5 py-1 rounded-lg ag-nav-item text-rose-500 text-[11px]"
                        >
                          移除成员（保留文件）
                        </button>
                      )}
                    </div>
                    {u.devices?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t ag-border">
                        {u.devices.map((d) => (
                          <div
                            key={d.id}
                            className="flex items-center gap-1.5 px-2 py-1 rounded-md ag-sidebar border ag-border text-[11px] text-sub"
                          >
                            <Smartphone className="w-3 h-3 text-muted" />
                            <span>{d.name}</span>
                            <button
                              onClick={() => handleRevokeDevice(u.id, d.id)}
                              className="text-rose-500 hover:underline ml-1"
                            >
                              踢下线
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'system' && (
            <>
              {/* 外观：深浅模式 + 统一主题色 */}
              <div className="ag-bubble rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-main">界面深浅模式</span>
                  <div className="inline-flex p-0.5 rounded-lg border ag-border ag-sidebar">
                    <button
                      type="button"
                      onClick={() => onChangeColorMode?.('light')}
                      className={`px-3 py-1 rounded-md flex items-center gap-1.5 ${
                        colorMode === 'light' ? 'ag-nav-active' : 'ag-nav-item'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" /> 浅色
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeColorMode?.('dark')}
                      className={`px-3 py-1 rounded-md flex items-center gap-1.5 ${
                        colorMode === 'dark' ? 'ag-nav-active' : 'ag-nav-item'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" /> 深色
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t ag-border">
                  <div className="font-medium text-main">主题色（同步输入盒光晕、发送按钮与品牌图标）</div>
                  <div className="grid grid-cols-3 gap-2">
                    {COLOR_THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onChangeTheme?.(t.id)}
                        className={`px-3 py-2 rounded-lg flex items-center gap-2 ${
                          theme === t.id ? 'ag-nav-active' : 'ag-nav-item'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ background: t.swatch }} />
                        <span className="truncate">{t.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t ag-border">
                  <div>
                    <div className="font-medium text-main">Windows 开机自动启动</div>
                    <div className="text-[11px] text-muted">开机后自动运行并常驻右下角托盘</div>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer text-sub">
                    <input
                      type="checkbox"
                      checked={autoLaunch}
                      onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
                      className="w-4 h-4"
                      style={{ accentColor: 'var(--theme-color)' }}
                    />
                    {autoLaunch ? '已开启' : '关闭'}
                  </label>
                </div>
              </div>

              {/* 内外网双地址智能切换 */}
              <form onSubmit={handleSaveRoutes} className="ag-bubble rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-main">内外网双地址智能切换</span>
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-medium"
                    style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}
                  >
                    当前：{routeKind === 'local' ? '局域网直连' : '外网连接'}
                  </span>
                </div>
                <div className="text-[11px] text-muted">
                  在家自动优先走局域网 IP 跑满千兆带宽，出门自动回落外网域名（同一后台、数据无缝同步）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-muted mb-1">局域网高速地址（可选）</label>
                    <input
                      value={localUrl}
                      onChange={(e) => setLocalUrl(e.target.value)}
                      placeholder="如 http://192.168.1.100:8787"
                      className="w-full rounded-lg ag-input px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted mb-1">外网域名 / IPv6 地址</label>
                    <input
                      value={remoteUrl}
                      onChange={(e) => setRemoteUrl(e.target.value)}
                      placeholder="如 https://memo.shawyoi.cn"
                      className="w-full rounded-lg ag-input px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={switchingRoute}
                  className="px-3.5 py-1.5 rounded-lg ag-send-btn font-medium disabled:opacity-50"
                >
                  {switchingRoute ? '正在探测最优线路...' : '保存并立即优选线路'}
                </button>
              </form>

              {/* 真实物理盘水位 */}
              <div className="ag-bubble rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-main">极空间挂载目录物理磁盘空间</span>
                  <span className="font-medium" style={{ color: 'var(--theme-color)' }}>
                    剩余 {formatBytes(me?.disk?.freeBytes)}
                  </span>
                </div>
                <div className="text-[11px] text-muted">
                  个人目录 <span className="font-mono text-sub">/users/{me?.user?.dir}</span> 当前已占{' '}
                  {formatBytes(me?.usedBytes)} · 总容量 {formatBytes(me?.disk?.totalBytes)}
                </div>
                {isAdmin && (
                  <div className="pt-1.5">
                    <button
                      onClick={handleReindex}
                      className="px-3 py-1.5 rounded-lg ag-nav-active inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> 扫描极空间目录重建索引
                    </button>
                  </div>
                )}
              </div>

              {/* 个人资料与改密 */}
              <form onSubmit={handleSaveProfile} className="ag-bubble rounded-xl p-4 space-y-3">
                <div className="font-medium text-main">修改个人昵称与密码</div>
                <div>
                  <label className="block text-[11px] text-muted mb-1">显示昵称</label>
                  <input
                    value={nick}
                    onChange={(e) => setNick(e.target.value)}
                    className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="原密码（修改密码时填）"
                    className="rounded-lg ag-input px-3 py-2 text-xs"
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="新密码（至少 6 位）"
                    className="rounded-lg ag-input px-3 py-2 text-xs"
                  />
                </div>
                <button type="submit" className="px-4 py-1.5 rounded-lg ag-send-btn font-medium">
                  保存修改
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
