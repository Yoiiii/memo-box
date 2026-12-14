import React, { useEffect, useState } from 'react';
import { KeyRound, LogIn, UserPlus, ShieldCheck, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import appIcon from '../assets/memobox-icon.png';

export default function MobileAuth({ client, initialConfig, onAuthenticated }) {
  const [remoteUrl, setRemoteUrl] = useState(initialConfig.remoteUrl || initialConfig.serverUrl || 'https://memo.shawyoi.cn');
  const [localUrl, setLocalUrl] = useState(initialConfig.localUrl || '');
  const [clientSecret, setClientSecret] = useState(initialConfig.clientSecret || '');
  const [status, setStatus] = useState(null); // null | { ok, initialized, kind, activeUrl }
  const [checking, setChecking] = useState(false);

  const [tab, setTab] = useState('login'); // 'login' | 'join'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [account, setAccount] = useState('admin');
  const [password, setPassword] = useState('');

  const [inviteCode, setInviteCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [joinDir, setJoinDir] = useState('');
  const [joinPassword, setJoinPassword] = useState('');

  const [setupName, setSetupName] = useState('管理员');
  const [setupDir, setSetupDir] = useState('admin');
  const [setupPassword, setSetupPassword] = useState('');

  const pickActiveUrl = async () => {
    const cleanLocal = localUrl.trim().replace(/\/+$/, '');
    const cleanRemote = remoteUrl.trim().replace(/\/+$/, '');
    client.updateConfig({ clientSecret });
    if (cleanLocal) {
      try {
        const res = await client.probeHealth(cleanLocal, 1500);
        return { activeUrl: cleanLocal, kind: 'local', health: res };
      } catch {
        // fallback
      }
    }
    const res = await client.probeHealth(cleanRemote, 5000);
    return { activeUrl: cleanRemote, kind: 'remote', health: res };
  };

  const checkServer = async () => {
    if (!remoteUrl.trim() && !localUrl.trim()) return;
    setChecking(true);
    setError('');
    try {
      const { activeUrl, kind, health } = await pickActiveUrl();
      client.updateConfig({ serverUrl: activeUrl, clientSecret });
      setStatus({ ...health, kind, activeUrl });
    } catch (err) {
      setStatus(null);
      setError(`连接失败：${err.message}`);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (remoteUrl || localUrl) checkServer();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!status?.ok) return;
    setLoading(true);
    setError('');
    try {
      const { activeUrl, kind } = await pickActiveUrl();
      client.updateConfig({ serverUrl: activeUrl, clientSecret });
      let res;
      if (status.initialized === false) {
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
      onAuthenticated({
        serverUrl: activeUrl,
        localUrl: localUrl.trim().replace(/\/+$/, ''),
        remoteUrl: remoteUrl.trim().replace(/\/+$/, ''),
        routeKind: kind,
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

  const isConnected = Boolean(status?.ok);
  const isInitialized = Boolean(status?.initialized);

  return (
    <div className="w-full h-full flex flex-col safe-top safe-bottom overflow-y-auto px-5 py-6">
      <div className="flex flex-col items-center text-center gap-2.5 mb-6 mt-2">
        <img src={appIcon} alt="拾光盒" className="w-16 h-16 rounded-2xl shadow-sm" />
        <div>
          <div className="text-lg font-semibold text-main">拾光盒 · MemoBox</div>
          <div className="text-xs text-muted mt-0.5">跨端文件传输 · 个人与家庭随身收纳</div>
        </div>
      </div>

      {/* 第 1 步：测试连接 */}
      <div className="ag-bubble rounded-2xl p-4 space-y-2.5 mb-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-main">1. 连接极空间后端</span>
          {isConnected && (
            <button
              type="button"
              onClick={checkServer}
              disabled={checking}
              className="text-xs px-2 py-0.5 rounded-md ag-nav-item flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} /> 重新检测
            </button>
          )}
        </div>
        <input
          value={remoteUrl}
          onChange={(e) => {
            setRemoteUrl(e.target.value);
            setStatus(null);
          }}
          placeholder="外网地址，如 https://memo.shawyoi.cn"
          className="w-full rounded-xl ag-input px-3 py-2.5 text-xs"
        />
        <input
          value={localUrl}
          onChange={(e) => {
            setLocalUrl(e.target.value);
            setStatus(null);
          }}
          placeholder="局域网地址（可选，在家自动优先），如 http://192.168.1.100:8787"
          className="w-full rounded-xl ag-input px-3 py-2 text-xs"
        />
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-muted shrink-0" />
          <input
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder="客户端隐身密钥（未配留空）"
            className="w-full rounded-xl ag-input px-3 py-2 text-xs"
          />
        </div>

        {!isConnected ? (
          <button
            type="button"
            onClick={checkServer}
            disabled={checking || (!remoteUrl.trim() && !localUrl.trim())}
            className="w-full py-2.5 rounded-xl ag-send-btn text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            {checking ? '正在测试连接...' : '测试连接'}
          </button>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-medium pt-0.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              连接成功（{status.kind === 'local' ? '局域网直连' : '外网连接'}）·{' '}
              {isInitialized ? '请登录或输邀请码' : '请初始化管理员'}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2.5 text-xs text-rose-600 flex items-start gap-2 mb-4">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="break-all">{error}</span>
        </div>
      )}

      {/* 第 2 步：连通后才显示登录/邀请码（已初始化则自动隐藏初始化） */}
      {isConnected && (
        <>
          {isInitialized ? (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl ag-sidebar border ag-border text-xs mb-4">
              <button
                type="button"
                onClick={() => { setTab('login'); setError(''); }}
                className={`py-2 rounded-lg flex items-center justify-center gap-1 ${tab === 'login' ? 'ag-nav-active' : 'ag-nav-item'}`}
              >
                <LogIn className="w-3.5 h-3.5" /> 账号登录
              </button>
              <button
                type="button"
                onClick={() => { setTab('join'); setError(''); }}
                className={`py-2 rounded-lg flex items-center justify-center gap-1 ${tab === 'join' ? 'ag-nav-active' : 'ag-nav-item'}`}
              >
                <UserPlus className="w-3.5 h-3.5" /> 邀请码加入
              </button>
            </div>
          ) : (
            <div className="text-xs text-amber-700 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2.5 flex items-center gap-2 mb-4">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>首次部署请先创建管理员账号（完成后自动关闭公开注册）</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            {!isInitialized ? (
              <>
                <input
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="管理员昵称"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
                <input
                  required
                  value={setupDir}
                  onChange={(e) => setSetupDir(e.target.value)}
                  placeholder="专属目录名（如 admin）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
                <input
                  required
                  minLength={6}
                  type="password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="设置管理员密码（至少 6 位）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
              </>
            ) : tab === 'login' ? (
              <>
                <input
                  required
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="账号 / 目录名（如 admin）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="登录密码"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
              </>
            ) : (
              <>
                <input
                  required
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="输入管理员生成的 8 位一次性邀请码"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm uppercase tracking-wider"
                />
                <input
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="你的昵称（如 妈妈 / 小红）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
                <input
                  value={joinDir}
                  onChange={(e) => setJoinDir(e.target.value)}
                  placeholder="自定义目录名（可选，留空自动生成）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
                <input
                  type="password"
                  value={joinPassword}
                  onChange={(e) => setJoinPassword(e.target.value)}
                  placeholder="设置密码（可选，留空则本机免密绑定）"
                  className="w-full rounded-xl ag-input px-3.5 py-2.5 text-sm"
                />
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl ag-send-btn text-sm font-medium disabled:opacity-50"
            >
              {loading
                ? '正在进入...'
                : !isInitialized
                ? '初始化并进入拾光盒'
                : tab === 'join'
                ? '验证邀请码并加入'
                : '登录 拾光盒'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
