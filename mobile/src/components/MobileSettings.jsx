import React, { useEffect, useState } from 'react';
import {
  X,
  Sun,
  Moon,
  LogOut,
  Copy,
  RefreshCw,
  Sparkles,
  Users,
  HardDrive,
  Plus,
  Trash2,
  Zap,
  Smartphone,
  CheckCircle2,
  ShieldAlert
} from 'lucide-react';
import { COLOR_THEMES } from '../themes';
import { formatBytes } from '../api';

const PRESETS = [
  {
    label: 'Gemini',
    name: 'Gemini 2.5 Flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    vision: true
  },
  {
    label: 'DeepSeek',
    name: 'DeepSeek Chat',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    vision: false
  },
  {
    label: '通义千问',
    name: 'Qwen Plus',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    vision: true
  }
];

export default function MobileSettings({
  client,
  me,
  initialTab = 'system',
  config,
  routeKind,
  colorMode,
  theme,
  onChangeColorMode,
  onChangeTheme,
  onUpdateRoutes,
  onProfileUpdated,
  onLogout,
  onClose
}) {
  const isAdmin = me?.user?.role === 'admin';
  const [tab, setTab] = useState(initialTab === 'family' && !isAdmin ? 'system' : initialTab);

  const [localUrl, setLocalUrl] = useState(config?.localUrl || '');
  const [remoteUrl, setRemoteUrl] = useState(config?.remoteUrl || config?.serverUrl || '');
  const [nick, setNick] = useState(me?.user?.name || '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [aiState, setAiState] = useState({ providers: [], activeProviderId: null, autoFallback: true });
  const [showAddAi, setShowAddAi] = useState(false);
  const [aiForm, setAiForm] = useState({ name: '', baseUrl: '', apiKey: '', model: '', vision: true, priority: 10 });
  const [testingId, setTestingId] = useState(null);

  const [users, setUsers] = useState([]);
  const [invite, setInvite] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const flash = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const loadAll = async () => {
    setError('');
    try {
      const ai = await client.getAiProviders();
      setAiState(ai);
      if (isAdmin) {
        const u = await client.getUsers();
        setUsers(u.users || []);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveRoutes = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await onUpdateRoutes({ localUrl, remoteUrl });
      flash(`已优选线路：${res.kind === 'local' ? '局域网高速直连' : '外网连接'}`);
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
      flash('个人资料已更新');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddProvider = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await client.addAiProvider({
        name: aiForm.name.trim(),
        baseUrl: aiForm.baseUrl.trim(),
        apiKey: aiForm.apiKey.trim(),
        model: aiForm.model.trim(),
        capabilities: aiForm.vision ? ['text', 'vision'] : ['text'],
        priority: Number(aiForm.priority) || 10,
        enabled: true
      });
      setAiState(res.state);
      setAiForm({ name: '', baseUrl: '', apiKey: '', model: '', vision: true, priority: 10 });
      setShowAddAi(false);
      flash('已添加并加密保存大模型渠道');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleTestProvider = async (id) => {
    setTestingId(id);
    setError('');
    try {
      const res = await client.testAiProvider(id);
      if (res.ok) flash(`连通成功 (${res.latencyMs}ms)`);
      else setError(`测速失败：${res.error || '未知错误'}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col" style={{ background: 'var(--ag-bg)' }}>
      <div className="safe-top px-4 py-3 border-b ag-sidebar flex items-center justify-between">
        <span className="text-sm font-semibold text-main">拾光盒 · 管理与系统设置</span>
        <button onClick={onClose} className="p-1.5 rounded-lg ag-nav-item">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="px-4 py-2 border-b ag-sidebar flex items-center gap-1.5 text-xs overflow-x-auto">
        <button onClick={() => setTab('ai')} className={`px-3 py-1.5 rounded-lg whitespace-nowrap flex items-center gap-1 ${tab === 'ai' ? 'ag-nav-active' : 'ag-nav-item'}`}>
          <Sparkles className="w-3.5 h-3.5" /> 多模型 AI 池
        </button>
        {isAdmin && (
          <button onClick={() => setTab('family')} className={`px-3 py-1.5 rounded-lg whitespace-nowrap flex items-center gap-1 ${tab === 'family' ? 'ag-nav-active' : 'ag-nav-item'}`}>
            <Users className="w-3.5 h-3.5" /> 家庭成员与邀请
          </button>
        )}
        <button onClick={() => setTab('system')} className={`px-3 py-1.5 rounded-lg whitespace-nowrap flex items-center gap-1 ${tab === 'system' ? 'ag-nav-active' : 'ag-nav-item'}`}>
          <HardDrive className="w-3.5 h-3.5" /> 外观、线路与账号
        </button>
      </div>

      {(notice || error) && (
        <div className="px-4 pt-3 space-y-2">
          {notice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-600 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
            </div>
          )}
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-600 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" /> {error}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs safe-bottom">
        {/* Tab 1: 多模型 AI 池（完整对齐 Windows 端） */}
        {tab === 'ai' && (
          <>
            <div className="ag-bubble rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <div>
                <div className="font-medium text-main">限额自动故障转移 (Auto-Fallback)</div>
                <div className="text-muted text-[11px] mt-0.5">429/余额不足/超时自动切换备用模型</div>
              </div>
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={aiState.autoFallback !== false}
                onChange={async (e) => {
                  const s = await client.updateAiSettings({ autoFallback: e.target.checked });
                  setAiState(s);
                }}
                className="w-4 h-4"
                style={{ accentColor: 'var(--theme-color)' }}
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="font-medium text-main">已配置模型 ({aiState.providers.length})</span>
              {isAdmin && (
                <button onClick={() => setShowAddAi((v) => !v)} className="px-3 py-1.5 rounded-lg ag-send-btn flex items-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> 添加模型
                </button>
              )}
            </div>

            {showAddAi && isAdmin && (
              <form onSubmit={handleAddProvider} className="ag-bubble rounded-2xl p-3.5 space-y-2.5" style={{ borderColor: 'var(--theme-border)' }}>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      type="button"
                      key={p.label}
                      onClick={() => setAiForm((f) => ({ ...f, name: p.name, baseUrl: p.baseUrl, model: p.model, vision: p.vision }))}
                      className="px-2 py-1 rounded-md ag-nav-item text-[11px]"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <input required value={aiForm.name} onChange={(e) => setAiForm({ ...aiForm, name: e.target.value })} placeholder="名称，如 Gemini 主力" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
                <input required value={aiForm.baseUrl} onChange={(e) => setAiForm({ ...aiForm, baseUrl: e.target.value })} placeholder="Base URL（OpenAI 兼容）" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
                <input required value={aiForm.model} onChange={(e) => setAiForm({ ...aiForm, model: e.target.value })} placeholder="Model ID，如 gemini-2.5-flash" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
                <input required type="password" value={aiForm.apiKey} onChange={(e) => setAiForm({ ...aiForm, apiKey: e.target.value })} placeholder="API Key (sk-...)" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-1.5 text-sub">
                    <input type="checkbox" checked={aiForm.vision} onChange={(e) => setAiForm({ ...aiForm, vision: e.target.checked })} style={{ accentColor: 'var(--theme-color)' }} />
                    支持识图
                  </label>
                  <button type="submit" className="px-3.5 py-1.5 rounded-lg ag-send-btn font-medium">保存</button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              {aiState.providers.length === 0 ? (
                <div className="ag-bubble rounded-2xl p-6 text-center text-muted">暂未配置大模型 API</div>
              ) : (
                aiState.providers.map((p) => {
                  const active = aiState.activeProviderId === p.id;
                  return (
                    <div key={p.id} className="ag-bubble rounded-2xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-main truncate">{p.name}</div>
                          <div className="text-muted text-[11px] truncate">{p.model} · {p.apiKeyMasked}</div>
                        </div>
                        {active && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] shrink-0" style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}>
                            当前主模型
                          </span>
                        )}
                      </div>
                      {isAdmin && (
                        <div className="flex items-center gap-1.5 pt-1 border-t ag-border">
                          {!active && (
                            <button
                              onClick={async () => {
                                const s = await client.updateAiSettings({ activeProviderId: p.id });
                                setAiState(s);
                                flash(`已切换主模型：${p.name}`);
                              }}
                              className="px-2.5 py-1 rounded-lg ag-nav-active text-[11px]"
                            >
                              设为主模型
                            </button>
                          )}
                          <button onClick={() => handleTestProvider(p.id)} disabled={testingId === p.id} className="px-2.5 py-1 rounded-lg ag-nav-item text-[11px] flex items-center gap-1">
                            <Zap className="w-3 h-3 text-amber-500" /> {testingId === p.id ? '测速中' : '测速'}
                          </button>
                          <button
                            onClick={async () => {
                              const r = await client.deleteAiProvider(p.id);
                              setAiState(r.state);
                              flash('已删除模型渠道');
                            }}
                            className="p-1 rounded-lg ag-nav-item text-rose-500 ml-auto"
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

        {/* Tab 2: 家庭成员与邀请（完整对齐 Windows 端） */}
        {tab === 'family' && isAdmin && (
          <>
            <div className="ag-bubble rounded-2xl p-4 space-y-2.5">
              <div className="font-medium text-main">生成家人一次性邀请码（10 分钟单次有效）</div>
              <div className="text-muted">家人在手机输入即可自助填昵称并建独立个人空间</div>
              <button
                onClick={async () => {
                  const res = await client.createInvite('new_member');
                  setInvite(res.invite);
                  flash('已生成一次性邀请码');
                }}
                className="w-full py-2.5 rounded-xl ag-send-btn font-medium"
              >
                生成一次性邀请码
              </button>
            </div>

            {invite && (
              <div className="ag-bubble rounded-2xl p-4 flex items-center justify-between" style={{ borderColor: 'var(--theme-border)' }}>
                <div>
                  <div className="text-muted text-[11px]">一次性邀请码</div>
                  <div className="font-mono text-xl font-bold tracking-[0.25em] text-main mt-1">{invite.code}</div>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(invite.code);
                    flash('已复制邀请码');
                  }}
                  className="px-3 py-2 rounded-xl ag-nav-active flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> 复制
                </button>
              </div>
            )}

            <div className="space-y-2">
              {users.map((u) => (
                <div key={u.id} className="ag-bubble rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-main">{u.name}</span>
                      <span className="ml-1.5 font-mono text-[11px] text-muted">/users/{u.dir}</span>
                      <div className="text-[11px] text-muted mt-0.5">已占 {formatBytes(u.usedBytes)} · {u.devices?.length || 0} 台设备</div>
                    </div>
                  </div>
                  {u.devices?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t ag-border">
                      {u.devices.map((d) => (
                        <div key={d.id} className="flex items-center gap-1 px-2 py-1 rounded-md ag-sidebar border ag-border text-[11px]">
                          <Smartphone className="w-3 h-3 text-muted" />
                          <span>{d.name}</span>
                          <button
                            onClick={async () => {
                              await client.revokeDevice(u.id, d.id);
                              await loadAll();
                              flash('已踢出设备');
                            }}
                            className="text-rose-500 ml-1"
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

        {/* Tab 3: 外观、线路与账号 */}
        {tab === 'system' && (
          <>
            <div className="ag-bubble rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-main">界面深浅模式</span>
                <div className="inline-flex p-0.5 rounded-lg border ag-border ag-sidebar">
                  <button onClick={() => onChangeColorMode('light')} className={`px-3 py-1 rounded-md flex items-center gap-1 ${colorMode === 'light' ? 'ag-nav-active' : 'ag-nav-item'}`}>
                    <Sun className="w-3.5 h-3.5" /> 浅色
                  </button>
                  <button onClick={() => onChangeColorMode('dark')} className={`px-3 py-1 rounded-md flex items-center gap-1 ${colorMode === 'dark' ? 'ag-nav-active' : 'ag-nav-item'}`}>
                    <Moon className="w-3.5 h-3.5" /> 深色
                  </button>
                </div>
              </div>
              <div className="pt-2 border-t ag-border space-y-2">
                <div className="font-medium text-main">主题色</div>
                <div className="grid grid-cols-3 gap-2">
                  {COLOR_THEMES.map((t) => (
                    <button key={t.id} onClick={() => onChangeTheme(t.id)} className={`px-2.5 py-2 rounded-xl flex items-center gap-2 ${theme === t.id ? 'ag-nav-active' : 'ag-nav-item'}`}>
                      <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ background: t.swatch }} />
                      <span>{t.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveRoutes} className="ag-bubble rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-main">内外网双地址自动切换</span>
                <span className="px-2 py-0.5 rounded-md text-[11px]" style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}>
                  {routeKind === 'local' ? '局域网直连' : '外网连接'}
                </span>
              </div>
              <input value={localUrl} onChange={(e) => setLocalUrl(e.target.value)} placeholder="局域网地址，如 http://192.168.1.100:8787" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
              <input value={remoteUrl} onChange={(e) => setRemoteUrl(e.target.value)} placeholder="外网地址，如 https://memo.shawyoi.cn" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
              <button type="submit" className="w-full py-2 rounded-xl ag-send-btn font-medium">保存并优选线路</button>
            </form>

            <div className="ag-bubble rounded-2xl p-4 space-y-2">
              <div className="font-medium text-main">极空间存储状态</div>
              <div className="text-muted">物理盘剩余：{formatBytes(me?.disk?.freeBytes)} · 我的已占：{formatBytes(me?.usedBytes)}</div>
              {isAdmin && (
                <button
                  onClick={async () => {
                    const res = await client.reindex();
                    flash(`重建索引完成，共 ${res.indexedCount} 条`);
                  }}
                  className="px-3 py-1.5 rounded-lg ag-nav-active inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 扫描极空间目录重建索引
                </button>
              )}
            </div>

            <form onSubmit={handleSaveProfile} className="ag-bubble rounded-2xl p-4 space-y-2.5">
              <div className="font-medium text-main">修改昵称与密码</div>
              <input value={nick} onChange={(e) => setNick(e.target.value)} placeholder="显示昵称" className="w-full rounded-xl ag-input px-3 py-2 text-xs" />
              <div className="grid grid-cols-2 gap-2">
                <input type="password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} placeholder="原密码" className="rounded-xl ag-input px-3 py-2 text-xs" />
                <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="新密码(>=6位)" className="rounded-xl ag-input px-3 py-2 text-xs" />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl ag-send-btn font-medium">保存资料</button>
            </form>

            <button onClick={onLogout} className="w-full py-3 rounded-xl ag-bubble text-rose-500 font-medium flex items-center justify-center gap-2">
              <LogOut className="w-4 h-4" /> 切换账号 / 退出登录
            </button>
          </>
        )}
      </div>
    </div>
  );
}
