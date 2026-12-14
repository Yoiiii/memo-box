import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Settings,
  Search,
  Pin,
  Paperclip,
  Image as ImageIcon,
  CheckSquare,
  Hash,
  Sparkles,
  Lock,
  ArrowUp,
  Trash2,
  Edit3,
  Copy,
  Check,
  RefreshCw,
  Bot,
  X,
  Download,
  User,
  Home,
  FolderOpen,
  FileText,
  Users,
  LogOut
} from 'lucide-react';
import appIcon from '../assets/memobox-icon.png';
import { formatBytes, formatTime } from '../api';
import MobileSettings from './MobileSettings';

function base64ToFile(base64, filename, mime) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], filename, { type: mime || 'application/octet-stream' });
}

function AuthImage({ client, relPath, alt }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    let active = true;
    client
      .fetchFileBlobUrl(relPath)
      .then((u) => {
        if (active) {
          url = u;
          setSrc(u);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [relPath]);

  if (!src) {
    return <div className="h-36 flex items-center justify-center text-xs text-muted ag-sidebar">加载图片中...</div>;
  }
  return <img src={src} alt={alt} className="max-h-64 w-full object-cover" />;
}

export default function MobileChat({
  client,
  me,
  config,
  routeKind,
  colorMode,
  theme,
  onChangeColorMode,
  onChangeTheme,
  onUpdateRoutes,
  onProfileUpdated,
  onLogout
}) {
  const isAdmin = me?.user?.role === 'admin';
  const [space, setSpace] = useState('private');
  const [filterType, setFilterType] = useState('all');
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);

  const [notes, setNotes] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(false);

  const [input, setInput] = useState('');
  const [noAI, setNoAI] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadTasks, setUploadTasks] = useState([]);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteWithFiles, setDeleteWithFiles] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [aiBusyId, setAiBusyId] = useState(null);
  const [aiAnswer, setAiAnswer] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [toast, setToast] = useState('');

  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState('system');

  const listEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const inputRef = useRef(null);
  const noteRefs = useRef(new Map());
  const uploadControllersRef = useRef(new Map());

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [nRes, tRes] = await Promise.all([
        client.getNotes({
          space,
          type: filterType,
          tag: activeTag || undefined,
          q: searchQuery.trim() || undefined
        }),
        client.getTags(space)
      ]);
      setNotes(nRes.notes || []);
      setTags(tRes.tags || []);
    } catch (err) {
      if (err.status === 401) onLogout();
      else showToast(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [space, filterType, activeTag, searchQuery]);

  const updateUploadTask = (id, patch) => {
    setUploadTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const cancelUploadTask = (id) => {
    const ctrl = uploadControllersRef.current.get(id);
    if (ctrl) ctrl.abort();
    updateUploadTask(id, { status: 'aborted' });
  };

  const cancelAllUploads = () => {
    for (const ctrl of uploadControllersRef.current.values()) ctrl.abort();
    setUploadTasks((prev) =>
      prev.map((t) => (t.status === 'queued' || t.status === 'uploading' ? { ...t, status: 'aborted' } : t))
    );
  };

  const handleFiles = async (fileList, customCaption = '') => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const caption = customCaption || input.trim();
    const isPrivateNoAI = noAI;
    if (!customCaption) setInput('');

    const batch = files.map((file, idx) => {
      const id = `mup_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      uploadControllersRef.current.set(id, controller);
      return {
        id,
        file,
        controller,
        task: { id, name: file.name, size: file.size, percent: 0, status: 'queued', error: '' }
      };
    });

    setUploadTasks((prev) => [...prev, ...batch.map((b) => b.task)]);

    for (const item of batch) {
      if (item.controller.signal.aborted) continue;
      updateUploadTask(item.id, { status: 'uploading', percent: 3 });
      try {
        const res = await client.uploadFile(item.file, {
          space,
          content: caption,
          noAI: isPrivateNoAI,
          signal: item.controller.signal,
          onProgress: (percent) => updateUploadTask(item.id, { percent })
        });
        setNotes((prev) => [...prev, res.note]);
        updateUploadTask(item.id, { status: 'done', percent: 100 });
      } catch (err) {
        if (err.name === 'AbortError' || item.controller.signal.aborted) {
          updateUploadTask(item.id, { status: 'aborted' });
        } else {
          updateUploadTask(item.id, { status: 'error', error: err.message });
        }
      } finally {
        uploadControllersRef.current.delete(item.id);
      }
    }

    setTimeout(() => {
      setUploadTasks((prev) => prev.filter((t) => t.status === 'queued' || t.status === 'uploading' || t.status === 'error'));
    }, 2500);
  };

  // 处理来自 Android 系统分享菜单的文字 / 图片 / 文件
  const processIncomingShare = async (detail) => {
    if (!detail) return;
    if (Array.isArray(detail.files) && detail.files.length > 0) {
      const converted = detail.files.map((f) => base64ToFile(f.base64, f.name, f.mime));
      await handleFiles(converted, detail.text || '');
    } else if (detail.text) {
      try {
        const res = await client.createNote({ space: 'private', content: detail.text });
        setNotes((prev) => [...prev, res.note]);
        showToast('已接收系统分享并存入极空间');
      } catch (err) {
        showToast(`接收分享失败：${err.message}`);
      }
    }
  };

  useEffect(() => {
    if (window.__MEMOBOX_PENDING_SHARE__) {
      const pending = window.__MEMOBOX_PENDING_SHARE__;
      window.__MEMOBOX_PENDING_SHARE__ = null;
      processIncomingShare(pending);
    }
    const onShared = (ev) => {
      window.__MEMOBOX_PENDING_SHARE__ = null;
      processIncomingShare(ev.detail);
    };
    window.addEventListener('memobox:shared', onShared);
    return () => window.removeEventListener('memobox:shared', onShared);
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [notes.length]);

  const pinnedNotes = useMemo(() => notes.filter((n) => n.pinned), [notes]);

  const openSettingsAt = (tab) => {
    setSettingsTab(tab);
    setShowDrawer(false);
    setShowSettings(true);
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      if (/^@ai\s+/i.test(text)) {
        const q = text.replace(/^@ai\s+/i, '').trim();
        setInput('');
        setAiAnswer({ loading: true, question: q });
        try {
          const res = await client.askAi(q);
          setAiAnswer({ loading: false, question: q, ...res });
        } catch (err) {
          setAiAnswer({ loading: false, question: q, error: err.message });
        }
        return;
      }
      const res = await client.createNote({ space, content: text, noAI });
      setInput('');
      setNoAI(false);
      setNotes((prev) => [...prev, res.note]);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleToggleTodo = async (note, lineIdx, nextChecked) => {
    const lines = String(note.content || '').split('\n');
    lines[lineIdx] = lines[lineIdx].replace(/-\s\[( |x|X)\]/, nextChecked ? '- [x]' : '- [ ]');
    try {
      const res = await client.updateNote(note.id, { content: lines.join('\n') });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleSaveEdit = async (noteId) => {
    try {
      const res = await client.updateNote(noteId, { content: editingText });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? res.note : n)));
      setEditingId(null);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleTogglePin = async (note) => {
    try {
      const res = await client.updateNote(note.id, { pinned: !note.pinned });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleAiNote = async (note) => {
    setAiBusyId(note.id);
    try {
      const hasImg = (note.attachments || []).some((a) => (a.mime || '').startsWith('image/'));
      const res = hasImg ? await client.visionNote(note.id) : await client.enrichNote(note.id);
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      showToast(`AI 解析完成（${res.provider}）`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setAiBusyId(null);
    }
  };

  const requestDelete = (note) => {
    setDeleteTarget(note);
    setDeleteWithFiles(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const hasFiles = (deleteTarget.attachments || []).length > 0;
      await client.deleteNote(deleteTarget.id, { deleteFiles: hasFiles ? deleteWithFiles : false });
      setNotes((prev) => prev.filter((n) => n.id !== deleteTarget.id));
      showToast(hasFiles && deleteWithFiles ? '已删除记录及对应文件' : '已删除记录');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = async (att) => {
    try {
      const url = await client.fetchFileBlobUrl(att.path);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      showToast(`下载失败：${err.message}`);
    }
  };

  return (
    <div className="w-full h-full flex flex-col relative" style={{ background: 'var(--ag-bg)' }}>
      {/* 左侧滑出抽屉侧边栏（完整对齐 Windows 端侧栏功能） */}
      {showDrawer && (
        <div className="fixed inset-0 z-40 flex">
          <aside className="w-64 h-full border-r ag-sidebar flex flex-col safe-top safe-bottom shadow-2xl">
            <div className="px-4 py-3 flex items-center justify-between border-b ag-border">
              <div className="flex items-center gap-2">
                <img src={appIcon} alt="拾光盒" className="w-6 h-6 rounded-lg" />
                <span className="text-sm font-semibold text-main">拾光盒</span>
              </div>
              <button onClick={() => setShowDrawer(false)} className="p-1.5 rounded-lg ag-nav-item">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
              {/* 空间 */}
              <div className="space-y-1">
                <div className="px-2 text-[11px] text-muted">空间</div>
                <button
                  onClick={() => { setSpace('private'); setActiveTag(''); setShowDrawer(false); }}
                  className={`w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ${space === 'private' ? 'ag-nav-active' : 'ag-nav-item'}`}
                >
                  <User className="w-4 h-4" /> 个人空间
                </button>
                <button
                  onClick={() => { setSpace('shared'); setActiveTag(''); setShowDrawer(false); }}
                  className={`w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ${space === 'shared' ? 'ag-nav-active' : 'ag-nav-item'}`}
                >
                  <Home className="w-4 h-4" /> 家庭共享
                </button>
              </div>

              {/* 分类 */}
              <div className="space-y-1">
                <div className="px-2 text-[11px] text-muted">分类筛选</div>
                {[
                  { id: 'all', label: '全部记录', icon: FolderOpen },
                  { id: 'text', label: '文字与待办', icon: FileText },
                  { id: 'image', label: '图片与截图', icon: ImageIcon },
                  { id: 'file', label: '文件附件', icon: Paperclip }
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => { setFilterType(item.id); setShowDrawer(false); }}
                      className={`w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ${filterType === item.id ? 'ag-nav-active' : 'ag-nav-item'}`}
                    >
                      <Icon className="w-4 h-4" /> {item.label}
                    </button>
                  );
                })}
              </div>

              {/* 管理快捷入口 */}
              <div className="space-y-1">
                <div className="px-2 text-[11px] text-muted">管理</div>
                <button onClick={() => openSettingsAt('ai')} className="w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ag-nav-item">
                  <Sparkles className="w-4 h-4" /> 多模型 AI 池
                </button>
                {isAdmin && (
                  <button onClick={() => openSettingsAt('family')} className="w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ag-nav-item">
                    <Users className="w-4 h-4" /> 家庭成员与邀请
                  </button>
                )}
              </div>

              {/* 标签 */}
              <div className="space-y-1.5">
                <div className="px-2 text-[11px] text-muted">标签</div>
                {tags.length === 0 ? (
                  <div className="px-2 text-[11px] text-muted">发消息带 #标签 自动归档</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5 px-1">
                    {tags.map((t) => (
                      <button
                        key={t.tag}
                        onClick={() => { setActiveTag((cur) => (cur === t.tag ? '' : t.tag)); setShowDrawer(false); }}
                        className={`px-2 py-1 rounded-md text-[11px] ${activeTag === t.tag ? 'ag-nav-active' : 'ag-nav-item'}`}
                      >
                        #{t.tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-3 border-t ag-border space-y-1">
              <button onClick={() => openSettingsAt('system')} className="w-full px-3 py-2 rounded-lg text-xs flex items-center justify-between ag-nav-item">
                <span className="flex items-center gap-2"><Settings className="w-4 h-4" /> 设置与外观</span>
                <span className="text-[11px] text-muted">余 {formatBytes(me?.disk?.freeBytes)}</span>
              </button>
              <button onClick={() => { setShowDrawer(false); onLogout(); }} className="w-full px-3 py-2 rounded-lg text-xs flex items-center gap-2 ag-nav-item text-rose-500">
                <LogOut className="w-4 h-4" /> 切换账号
              </button>
            </div>
          </aside>
          <div className="flex-1 bg-black/35" onClick={() => setShowDrawer(false)} />
        </div>
      )}

      {/* 顶部栏 */}
      <header className="safe-top px-3 py-2.5 border-b ag-sidebar flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={() => setShowDrawer(true)} className="p-1.5 rounded-lg ag-nav-item shrink-0" title="打开左侧菜单">
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-main truncate flex items-center gap-1.5">
              <span>{space === 'shared' ? '家庭共享' : '个人空间'}</span>
              {activeTag && (
                <button onClick={() => setActiveTag('')} className="px-1.5 py-0.5 rounded ag-nav-active text-[10px] inline-flex items-center gap-0.5">
                  #{activeTag} <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button onClick={() => setShowSearch((v) => !v)} className="p-2 rounded-lg ag-nav-item">
            <Search className="w-4 h-4" />
          </button>
          <button onClick={loadData} className="p-2 rounded-lg ag-nav-item">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => openSettingsAt('system')} className="p-2 rounded-lg ag-nav-item">
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {showSearch && (
        <div className="px-3.5 py-2 border-b ag-sidebar">
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索笔记、文件名或 #标签..."
            className="w-full rounded-xl ag-input px-3 py-1.5 text-xs"
          />
        </div>
      )}

      {/* 顶部置顶区 */}
      {pinnedNotes.length > 0 && (
        <div className="px-3.5 py-2 border-b ag-sidebar space-y-1 shrink-0">
          {pinnedNotes.map((pn) => (
            <div
              key={pn.id}
              onClick={() => noteRefs.current.get(pn.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Pin className="w-3 h-3 text-amber-600 shrink-0" />
                <span className="truncate font-medium text-main">
                  {pn.content?.split('\n')[0] || pn.attachments?.[0]?.name}
                </span>
              </div>
              <button onClick={(e) => { e.stopPropagation(); handleTogglePin(pn); }} className="text-[11px] text-muted shrink-0">取消</button>
            </div>
          ))}
        </div>
      )}

      {(toast || uploadTasks.length > 0) && (
        <div className="px-3.5 pt-2 space-y-1.5 shrink-0">
          {uploadTasks.length > 0 && (
            <div className="rounded-xl ag-bubble p-2.5 space-y-2 text-xs max-h-40 overflow-y-auto">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-main">
                  上传队列 ({uploadTasks.filter((t) => t.status === 'done').length}/{uploadTasks.length})
                </span>
                <div className="flex items-center gap-2">
                  {uploadTasks.some((t) => t.status === 'queued' || t.status === 'uploading') && (
                    <button onClick={cancelAllUploads} className="text-rose-500">全部中断</button>
                  )}
                  {uploadTasks.every((t) => t.status !== 'queued' && t.status !== 'uploading') && (
                    <button onClick={() => setUploadTasks([])} className="text-muted">清空</button>
                  )}
                </div>
              </div>
              {uploadTasks.map((t) => (
                <div key={t.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-main">{t.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-muted">
                        {t.status === 'queued'
                          ? '等待中'
                          : t.status === 'uploading'
                          ? `${t.percent}%`
                          : t.status === 'done'
                          ? '已完成'
                          : t.status === 'aborted'
                          ? '已中断'
                          : '失败'}
                      </span>
                      {(t.status === 'queued' || t.status === 'uploading') && (
                        <button
                          onClick={() => cancelUploadTask(t.id)}
                          className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 text-[10px]"
                        >
                          中断
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: 'var(--ag-nav-hover)' }}>
                    <div
                      className="h-full transition-all"
                      style={{
                        width: `${t.percent}%`,
                        background: t.status === 'error' || t.status === 'aborted' ? '#E11D48' : 'var(--theme-color)'
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          {toast && <div className="rounded-xl ag-bubble px-3 py-1.5 text-xs text-main">{toast}</div>}
        </div>
      )}

      {aiAnswer && (
        <div className="mx-3.5 mt-2 rounded-xl ag-bubble p-3 space-y-1.5 shrink-0" style={{ borderColor: 'var(--theme-border)' }}>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium flex items-center gap-1" style={{ color: 'var(--theme-color)' }}>
              <Bot className="w-3.5 h-3.5" /> @AI：{aiAnswer.question}
            </span>
            <button onClick={() => setAiAnswer(null)}><X className="w-4 h-4 text-muted" /></button>
          </div>
          {aiAnswer.loading ? (
            <div className="text-xs text-muted animate-pulse">正在检索你的记录...</div>
          ) : aiAnswer.error ? (
            <div className="text-xs text-rose-500">{aiAnswer.error}</div>
          ) : (
            <div className="text-xs text-main whitespace-pre-wrap leading-relaxed">{aiAnswer.answer}</div>
          )}
        </div>
      )}

      {/* 消息流（内容与文件在上，时间与操作按钮在底部） */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
        {notes.map((note) => {
          const isEditing = editingId === note.id;
          return (
            <div
              key={note.id}
              ref={(el) => {
                if (el) noteRefs.current.set(note.id, el);
                else noteRefs.current.delete(note.id);
              }}
              className="ag-bubble rounded-2xl p-3.5"
            >
              {/* 正文或编辑 */}
              {isEditing ? (
                <div className="space-y-2">
                  <textarea rows={3} value={editingText} onChange={(e) => setEditingText(e.target.value)} className="w-full rounded-xl ag-input p-2.5 text-xs" />
                  <div className="flex justify-end gap-1.5">
                    <button onClick={() => setEditingId(null)} className="px-3 py-1 rounded-lg ag-nav-item text-xs">取消</button>
                    <button onClick={() => handleSaveEdit(note.id)} className="px-3 py-1 rounded-lg ag-send-btn text-xs">保存</button>
                  </div>
                </div>
              ) : (
                <div className="text-[13px] leading-relaxed text-main whitespace-pre-wrap break-words space-y-1">
                  {String(note.content || '').split('\n').map((line, idx) => {
                    const m = line.match(/^(\s*)-\s\[( |x|X)\]\s(.*)$/);
                    if (m) {
                      const checked = m[2].toLowerCase() === 'x';
                      return (
                        <label key={idx} className="flex items-start gap-2 py-0.5">
                          <input type="checkbox" checked={checked} onChange={() => handleToggleTodo(note, idx, !checked)} className="mt-1" style={{ accentColor: 'var(--theme-color)' }} />
                          <span className={checked ? 'line-through text-muted' : ''}>{m[3]}</span>
                        </label>
                      );
                    }
                    return <div key={idx}>{line}</div>;
                  })}
                </div>
              )}

              {/* 附件 */}
              {note.attachments?.length > 0 && (
                <div className="mt-2.5 space-y-2">
                  {note.attachments.map((att, idx) => {
                    const isImg = (att.mime || '').startsWith('image/');
                    return (
                      <div key={idx} className="rounded-xl overflow-hidden ag-file-row">
                        {isImg && <AuthImage client={client} relPath={att.path} alt={att.name} />}
                        <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-main truncate">{att.name}</div>
                            <div className="text-[11px] text-muted">{formatBytes(att.size)}</div>
                          </div>
                          <button onClick={() => handleDownload(att)} className="px-2.5 py-1 rounded-lg ag-nav-active inline-flex items-center gap-1 text-[11px] shrink-0">
                            <Download className="w-3 h-3" /> 保存
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* AI 摘要 */}
              {note.aiSummary && (
                <div className="mt-2.5 px-3 py-2 rounded-xl border ag-sidebar text-xs text-sub flex items-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--theme-color)' }} />
                  <span>{note.aiSummary}</span>
                </div>
              )}

              {/* 底部时间与功能操作栏 */}
              <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t ag-border/60 text-[11px] text-muted">
                <div className="flex items-center gap-1.5 min-w-0">
                  {space === 'shared' && <span className="font-medium text-main truncate">{note.author} ·</span>}
                  <span>{formatTime(note.time)}</span>
                  {note.pinned && <span className="px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-600 text-[10px]">已置顶</span>}
                  {note.noAI && <span className="px-1.5 py-0.5 rounded bg-rose-500/12 text-rose-600 text-[10px]">绝密</span>}
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(note.content || '');
                      setCopiedId(note.id);
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                    className="p-1.5 rounded-md ag-nav-item"
                  >
                    {copiedId === note.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    onClick={() => { setEditingId(note.id); setEditingText(note.content || ''); }}
                    className="p-1.5 rounded-md ag-nav-item"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => handleTogglePin(note)} className={`p-1.5 rounded-md ag-nav-item ${note.pinned ? 'text-amber-600' : ''}`}>
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  {!note.noAI && (
                    <button onClick={() => handleAiNote(note)} disabled={aiBusyId === note.id} className="p-1.5 rounded-md ag-nav-item" style={{ color: 'var(--theme-color)' }}>
                      <Sparkles className={`w-3.5 h-3.5 ${aiBusyId === note.id ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                  <button onClick={() => requestDelete(note)} className="p-1.5 rounded-md ag-nav-item text-rose-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={listEndRef} />
      </div>

      {/* 底部 20px 柔光输入盒 */}
      <div className="px-3 pt-2 safe-bottom shrink-0">
        <div className="ag-composer px-3.5 pt-2.5 pb-2">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="记下灵感、#标签、@AI 提问，或传图/文件..."
            className="w-full bg-transparent text-xs text-main resize-none focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-between pt-1.5">
            <div className="flex items-center gap-0.5 text-sub">
              <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }} />
              <input ref={imageInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }} />
              <button onClick={() => fileInputRef.current?.click()} className="p-2 rounded-lg ag-nav-item"><Paperclip className="w-4 h-4" /></button>
              <button onClick={() => imageInputRef.current?.click()} className="p-2 rounded-lg ag-nav-item"><ImageIcon className="w-4 h-4" /></button>
              <button onClick={() => { setInput((v) => (v ? `${v}\n- [ ] ` : '- [ ] ')); inputRef.current?.focus(); }} className="p-2 rounded-lg ag-nav-item"><CheckSquare className="w-4 h-4" /></button>
              <button onClick={() => { setInput((v) => `${v}#`); inputRef.current?.focus(); }} className="p-2 rounded-lg ag-nav-item"><Hash className="w-4 h-4" /></button>
              <button onClick={() => { setInput((v) => (v.startsWith('@AI ') ? v : `@AI ${v}`)); inputRef.current?.focus(); }} className="px-1.5 py-1 rounded-lg ag-nav-item inline-flex items-center gap-0.5 text-[11px]">
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--theme-color)' }} /> AI
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setNoAI((v) => !v)}
                className="px-2 py-1 rounded-lg ag-nav-item inline-flex items-center gap-1 text-[11px]"
                style={noAI ? { background: 'rgba(225,29,72,0.10)', color: '#E11D48' } : undefined}
              >
                <Lock className="w-3 h-3" /> 绝密
              </button>
              <button
                onClick={handleSend}
                disabled={sending || !input.trim()}
                className="ag-send-btn w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-5">
          <div className="w-full max-w-sm rounded-2xl border ag-border p-4 space-y-3.5 text-xs shadow-2xl" style={{ background: 'var(--ag-bg)' }}>
            <div className="text-sm font-semibold text-main">确认删除这条记录？</div>
            <div className="rounded-xl ag-sidebar border ag-border p-2.5 text-sub break-all max-h-24 overflow-y-auto">
              {deleteTarget.content || deleteTarget.attachments?.[0]?.name || '选中的记录'}
            </div>
            {deleteTarget.attachments?.length > 0 && (
              <label className="flex items-center gap-2 text-main">
                <input
                  type="checkbox"
                  checked={deleteWithFiles}
                  onChange={(e) => setDeleteWithFiles(e.target.checked)}
                  className="w-4 h-4"
                  style={{ accentColor: 'var(--theme-color)' }}
                />
                <span>同时删除极空间中对应的原始文件 ({deleteTarget.attachments.length} 个)</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="px-3.5 py-2 rounded-lg ag-nav-item">
                取消
              </button>
              <button onClick={confirmDelete} disabled={deleting} className="px-4 py-2 rounded-lg bg-rose-500 text-white font-medium disabled:opacity-50">
                {deleting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <MobileSettings
          client={client}
          me={me}
          initialTab={settingsTab}
          config={config}
          routeKind={routeKind}
          colorMode={colorMode}
          theme={theme}
          onChangeColorMode={onChangeColorMode}
          onChangeTheme={onChangeTheme}
          onUpdateRoutes={onUpdateRoutes}
          onProfileUpdated={onProfileUpdated}
          onLogout={() => {
            setShowSettings(false);
            onLogout();
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
