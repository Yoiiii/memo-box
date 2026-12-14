import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  ShieldCheck,
  UserPlus,
  LogIn,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Minus,
  X,
  Sun,
  Moon,
  Palette
} from 'lucide-react';
import BrandLogo from './BrandLogo';
import { COLOR_THEMES } from '../themes';

export default function AuthView({
  client,
  initialConfig,
  colorMode,
  theme,
  onChangeColorMode,
  onChangeTheme,
  onAuthenticated
}) {
  const [serverUrl, setServerUrl] = useState(initialConfig.serverUrl || 'https://memo.shawyoi.cn');
  const [clientSecret, setClientSecret] = useState(initialConfig.clientSecret || '');
  const [serverStatus, setServerStatus] = useState(null); // null | { ok, initialized, disk }
  const [checking, setChecking] = useState(false);
  const [showThemes, setShowThemes] = useState(false);

  const [tab, setTab] = useState('login'); // 'login' | 'join' | 'setup'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [setupName, setSetupName] = useState('管理员');
  const [setupDir, setSetupDir] = useState('admin');
  const [setupPassword, setSetupPassword] = useState('');

  const [account, setAccount] = useState('admin');
  const [password, setPassword] = useState('');

  const [inviteCode, setInviteCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinDir, setJoinDir] = useState('');
  const [joinPassword, setJoinPassword] = useState('');

  const syncConfigToMain = async (url, secret, token = '') => {
    client.updateConfig({ serverUrl: url, clientSecret: secret, token });
    await window.zdrop?.setConfig({ serverUrl: url, remoteUrl: url, clientSecret: secret, token });
  };

  const checkServer = async (urlOverride) => {
    const targetUrl = (urlOverride ?? serverUrl).trim().replace(/\/+$/, '');
    if (!targetUrl) return;
    setChecking(true);
    setError('');
    try {
      await syncConfigToMain(targetUrl, clientSecret);
      const res = await client.health();
      setServerStatus(res);
      if (res.initialized === false) {
        setTab('setup');
      } else {
        setTab((cur) => (cur === 'setup' ? 'login' : cur));
      }
    } catch (err) {
      setServerStatus(null);
      setError(`无法连接服务端：${err.message}`);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (serverUrl) checkServer(serverUrl);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!serverStatus?.ok) return;
    setError('');
    setLoading(true);
    try {
      await syncConfigToMain(serverUrl, clientSecret);
      let res;
      if (serverStatus.initialized === false) {
        res = await client.setupAdmin({ name: setupName, dir: setupDir, password: setupPassword });
      } else if (tab === 'login') {
        res = await client.login({ account, password });
      } else {
        res = await client.joinWithInvite({
          code: inviteCode.trim().toUpperCase(),
          name: joinName.trim(),
          customDir: joinDir.trim(),
          password: joinPassword
        });
      }
      await syncConfigToMain(serverUrl, clientSecret, res.token);
      onAuthenticated({
        serverUrl: serverUrl.trim().replace(/\/+$/, ''),
        remoteUrl: serverUrl.trim().replace(/\/+$/, ''),
        clientSecret,
        token: res.token,
        user: res.user,
        device: res.device
      });
    } catch (err) {
      setError(err.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  const isConnected = Boolean(serverStatus?.ok);
  const isInitialized = Boolean(serverStatus?.initialized);

  return (
    <div className="w-full h-full p-2">
      <div className="ag-win rounded-2xl w-full h-full flex flex-col overflow-hidden">
        {/* 顶部栏（深浅切换已收入主题面板，顶栏仅保留主题 / 最小化 / 关闭） */}
        <div className="app-drag flex items-center justify-between px-4 py-3 border-b ag-sidebar">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="w-7 h-7 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-main leading-tight">拾光盒 · MemoBox</div>
              <div className="text-[11px] text-muted">跨端文件传输 · 随身灵感收纳</div>
            </div>
          </div>
          <div className="app-no-drag flex items-center gap-0.5">
            <button
              onClick={() => setShowThemes((v) => !v)}
              className={`p-1.5 rounded-md ${showThemes ? 'ag-nav-active' : 'ag-nav-item'}`}
              title="外观与主题"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => window.zdrop?.minimize()} className="p-1.5 rounded-md ag-nav-item" title="最小化">
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => window.zdrop?.hideToTray()} className="p-1.5 rounded-md ag-nav-item" title="隐藏到托盘">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 主题面板（含深浅模式 + 6 套主题色） */}
        {showThemes && (
          <div className="px-4 py-2.5 border-b ag-sidebar space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted">明暗模式</span>
              <div className="inline-flex p-0.5 rounded-lg border ag-border" style={{ background: 'var(--ag-bg)' }}>
                <button
                  type="button"
                  onClick={() => onChangeColorMode('light')}
                  className={`px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1 ${
                    colorMode === 'light' ? 'ag-nav-active' : 'ag-nav-item'
                  }`}
                >
                  <Sun className="w-3 h-3" /> 浅色
                </button>
                <button
                  type="button"
                  onClick={() => onChangeColorMode('dark')}
                  className={`px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1 ${
                    colorMode === 'dark' ? 'ag-nav-active' : 'ag-nav-item'
                  }`}
                >
                  <Moon className="w-3 h-3" /> 深色
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">主题色</span>
              <div className="flex items-center gap-2">
                {COLOR_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onChangeTheme(t.id)}
                    title={t.name}
                    className="w-4 h-4 rounded-full transition"
                    style={{
                      background: t.swatch,
                      boxShadow: theme === t.id ? '0 0 0 2px var(--ag-sidebar), 0 0 0 3.5px var(--theme-color)' : 'none'
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 主体区 */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* 第 1 步：连接服务端 */}
          <div className="ag-bubble rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-main">1. 连接极空间后端</span>
              {isConnected && (
                <button
                  type="button"
                  onClick={() => checkServer()}
                  disabled={checking}
                  className="text-[11px] px-2 py-0.5 rounded-md ag-nav-item flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
                  重新检测
                </button>
              )}
            </div>
            <input
              type="text"
              value={serverUrl}
              onChange={(e) => {
                setServerUrl(e.target.value);
                setServerStatus(null);
              }}
              placeholder="如 https://memo.shawyoi.cn 或 http://192.168.x.x:8787"
              className="w-full rounded-lg ag-input px-3 py-2 text-xs"
            />
            <div className="flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-muted shrink-0" />
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => {
                  setClientSecret(e.target.value);
                }}
                placeholder="客户端隐身密钥（未配留空）"
                className="w-full rounded-lg ag-input px-3 py-1.5 text-xs"
              />
            </div>

            {!isConnected ? (
              <button
                type="button"
                onClick={() => checkServer()}
                disabled={checking || !serverUrl.trim()}
                className="w-full py-2 rounded-lg ag-send-btn text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? '正在测试连接...' : '测试连接'}
              </button>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>
                  连接成功 · {isInitialized ? '请登录或输入家庭邀请码' : '检测到首次部署，请初始化管理员'}
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-600 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-all">{error}</span>
            </div>
          )}

          {/* 第 2 步：连接成功后才展示登录 / 邀请码 / 首次初始化 */}
          {isConnected && (
            <>
              {isInitialized ? (
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl ag-sidebar border ag-border text-xs">
                  <button
                    type="button"
                    onClick={() => { setTab('login'); setError(''); }}
                    className={`py-1.5 rounded-lg flex items-center justify-center gap-1 ${
                      tab === 'login' ? 'ag-nav-active' : 'ag-nav-item'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5" /> 账号登录
                  </button>
                  <button
                    type="button"
                    onClick={() => { setTab('join'); setError(''); }}
                    className={`py-1.5 rounded-lg flex items-center justify-center gap-1 ${
                      tab === 'join' ? 'ag-nav-active' : 'ag-nav-item'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" /> 邀请码加入
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-amber-700 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>首次初始化管理员后将永久关闭公开注册，后续仅支持邀请码加入。</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                {!isInitialized ? (
                  <>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs text-muted mb-1">管理员昵称</label>
                        <input
                          required
                          value={setupName}
                          onChange={(e) => setSetupName(e.target.value)}
                          className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted mb-1">专属目录名</label>
                        <input
                          required
                          value={setupDir}
                          onChange={(e) => setSetupDir(e.target.value)}
                          className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">设置管理员密码（至少 6 位）</label>
                      <input
                        required
                        minLength={6}
                        type="password"
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        placeholder="设置强密码"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                  </>
                ) : tab === 'login' ? (
                  <>
                    <div>
                      <label className="block text-xs text-muted mb-1">账号 / 目录名</label>
                      <input
                        required
                        value={account}
                        onChange={(e) => setAccount(e.target.value)}
                        placeholder="如 admin 或 u_8k3m9p"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">密码</label>
                      <input
                        required
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="请输入登录密码"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="block text-xs text-muted mb-1">一次性邀请码（管理员生成）</label>
                      <input
                        required
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value)}
                        placeholder="输入 8 位邀请码"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs uppercase tracking-wider"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">你的昵称</label>
                      <input
                        required
                        value={joinName}
                        onChange={(e) => setJoinName(e.target.value)}
                        placeholder="如 妈妈 / 小红（随时可改）"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">自定义目录名（可选，留空自动生成）</label>
                      <input
                        value={joinDir}
                        onChange={(e) => setJoinDir(e.target.value)}
                        placeholder="留空自动生成如 u_8k3m9p"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-muted mb-1">登录密码（可选，留空则本机免密绑定）</label>
                      <input
                        type="password"
                        value={joinPassword}
                        onChange={(e) => setJoinPassword(e.target.value)}
                        placeholder="至少 6 位，或留空"
                        className="w-full rounded-lg ag-input px-3 py-2 text-xs"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 rounded-xl ag-send-btn text-xs font-medium disabled:opacity-50"
                >
                  {loading
                    ? '正在进入...'
                    : !isInitialized
                    ? '初始化管理员并进入拾光盒'
                    : tab === 'join'
                    ? '验证邀请码并进入个人空间'
                    : '登录 拾光盒 · MemoBox'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
