import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  Home,
  Pin,
  PinOff,
  Maximize2,
  Minimize2,
  Settings,
  X,
  Plus,
  ArrowUp,
  Search,
  Sparkles,
  Trash2,
  Edit3,
  Copy,
  Check,
  FileText,
  Image as ImageIcon,
  FolderOpen,
  Paperclip,
  Download,
  Lock,
  LogOut,
  CheckSquare,
  CircleDot,
  Bot,
  Sun,
  Moon,
  Palette,
  Users,
  Hash
} from 'lucide-react';
import { formatBytes, formatTime } from '../api';
import { COLOR_THEMES } from '../themes';
import BrandLogo from './BrandLogo';
import AdminModal from './AdminModal';

function renderContentWithTodos(content, onToggleTodo) {
  const lines = String(content || '').split('\n');
  return (
    <div className="space-y-1 text-[13px] leading-relaxed text-main whitespace-pre-wrap break-words select-text">
      {lines.map((line, idx) => {
        const todoMatch = line.match(/^(\s*)-\s\[( |x|X)\]\s(.*)$/);
        if (todoMatch) {
          const checked = todoMatch[2].toLowerCase() === 'x';
          return (
            <label
              key={idx}
              className="flex items-start gap-2 cursor-pointer py-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggleTodo(idx, !checked)}
                className="mt-1 rounded cursor-pointer"
                style={{ accentColor: 'var(--theme-color)' }}
              />
              <span className={checked ? 'line-through text-muted' : 'text-main'}>
                {todoMatch[3]}
              </span>
            </label>
          );
        }
        const parts = line.split(/(#[\u4e00-\u9fa5\w-]+)/g);
        return (
          <div key={idx} className="min-h-[1em]">
            {parts.map((part, i) =>
              part.startsWith('#') ? (
                <span key={i} className="font-medium" style={{ color: 'var(--theme-color)' }}>
                  {part}
                </span>
              ) : (
                <React.Fragment key={i}>{part}</React.Fragment>
              )
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function ChatWorkspace({
  client,
  me,
  mode,
  colorMode,
  theme,
  alwaysOnTop,
  connectionConfig,
  routeKind,
  onUpdateRoutes,
  onToggleColorMode,
  onChangeColorMode,
  onChangeTheme,
  onSetMode,
  onToggleAlwaysOnTop,
  onLogout,
  onProfileUpdated
}) {
  const [space, setSpace] = useState('private'); // 'private' (个人空间) | 'shared' (家庭共享)
  const [filterType, setFilterType] = useState('all');
  const [activeTag, setActiveTag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [notes, setNotes] = useState([]);
  const [tags, setTags] = useState([]);
  const [aiState, setAiState] = useState({ providers: [], activeProviderId: null });
  const [wsStatus, setWsStatus] = useState('connecting');

  const [input, setInput] = useState('');
  const [noAI, setNoAI] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadTasks, setUploadTasks] = useState([]); // [{ id, name, size, percent, status, error }]
  const [dragActive, setDragActive] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteWithFiles, setDeleteWithFiles] = useState(true);
  const [deleting, setDeleting] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [aiBusyId, setAiBusyId] = useState(null);
  const [aiAnswer, setAiAnswer] = useState(null);
  const [toast, setToast] = useState('');

  const [showAdmin, setShowAdmin] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState('ai');
  const [showThemes, setShowThemes] = useState(false);

  const listEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const inputRef = useRef(null);
  const noteRefs = useRef(new Map());
  const uploadControllersRef = useRef(new Map());

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const loadAiProviders = async () => {
    try {
      const data = await client.getAiProviders();
      setAiState(data || { providers: [], activeProviderId: null });
    } catch {
      // ignore
    }
  };

  const loadData = async () => {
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
    }
  };

  useEffect(() => {
    loadData();
  }, [space, filterType, activeTag, searchQuery]);

  useEffect(() => {
    loadAiProviders();
  }, []);

  useEffect(() => {
    const closeWs = client.createWebSocket({
      onStatus: setWsStatus,
      onEvent: (evt) => {
        if (!evt || !evt.event) return;
        if (evt.event === 'note.created' && evt.space === space) {
          setNotes((prev) => (prev.some((n) => n.id === evt.note.id) ? prev : [...prev, evt.note]));
        } else if (evt.event === 'note.updated' && evt.space === space) {
          setNotes((prev) => prev.map((n) => (n.id === evt.note.id ? evt.note : n)));
        } else if (evt.event === 'note.deleted' && evt.space === space) {
          setNotes((prev) => prev.filter((n) => n.id !== evt.id));
        }
      }
    });
    return () => closeWs();
  }, [space]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [notes.length]);

  const pinnedNotes = useMemo(() => notes.filter((n) => n.pinned), [notes]);

  const activeProvider = useMemo(() => {
    const enabled = (aiState.providers || []).filter((p) => p.enabled !== false);
    return enabled.find((p) => p.id === aiState.activeProviderId) || enabled[0] || null;
  }, [aiState]);

  const openAdminAt = (tab) => {
    setAdminInitialTab(tab);
    setShowAdmin(true);
  };

  const handleCycleModel = async () => {
    const enabled = (aiState.providers || []).filter((p) => p.enabled !== false);
    if (enabled.length === 0) {
      openAdminAt('ai');
      return;
    }
    if (me?.user?.role !== 'admin' || enabled.length === 1) {
      openAdminAt('ai');
      return;
    }
    const idx = enabled.findIndex((p) => p.id === activeProvider?.id);
    const next = enabled[(idx + 1) % enabled.length];
    try {
      const state = await client.updateAiSettings({ activeProviderId: next.id });
      setAiState(state);
      showToast(`已切换主模型为：${next.name}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleWindowPinToggle = async () => {
    const next = !alwaysOnTop;
    await onToggleAlwaysOnTop();
    showToast(next ? '已开启窗口置顶（始终悬浮最前）' : '已取消窗口置顶');
  };

  const handleSendText = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      if (/^@ai\s+/i.test(text)) {
        const question = text.replace(/^@ai\s+/i, '').trim();
        setInput('');
        setAiAnswer({ loading: true, question });
        try {
          const res = await client.askAi(question, { includeShared: true });
          setAiAnswer({ loading: false, question, ...res });
        } catch (err) {
          setAiAnswer({ loading: false, question, error: err.message });
        }
        return;
      }

      const res = await client.createNote({ space, content: text, noAI });
      setInput('');
      setNoAI(false);
      setNotes((prev) => (prev.some((n) => n.id === res.note.id) ? prev : [...prev, res.note]));
    } catch (err) {
      showToast(err.message);
    } finally {
      setSending(false);
    }
  };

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

  const handleFilesUpload = async (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const caption = input.trim();
    const isPrivateNoAI = noAI;
    setInput('');

    const batch = files.map((file, idx) => {
      const id = `up_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
      const controller = new AbortController();
      uploadControllersRef.current.set(id, controller);
      return {
        id,
        file,
        controller,
        task: { id, name: file.name, size: file.size, percent: 0, status: 'queued', error: '' }
      };
    });

    // 先把所有选中文件全部展示进上传队列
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
        setNotes((prev) => (prev.some((n) => n.id === res.note.id) ? prev : [...prev, res.note]));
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

    // 2.5 秒后自动清理已完成或已中断的条目
    setTimeout(() => {
      setUploadTasks((prev) => prev.filter((t) => t.status === 'queued' || t.status === 'uploading' || t.status === 'error'));
    }, 2500);
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      handleFilesUpload(files);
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
      const nextPinned = !note.pinned;
      const res = await client.updateNote(note.id, { pinned: nextPinned });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      showToast(nextPinned ? '已置顶到顶部置顶区' : '已取消置顶');
    } catch (err) {
      showToast(err.message);
    }
  };

  const requestDeleteNote = (note) => {
    setDeleteTarget(note);
    setDeleteWithFiles(true);
  };

  const confirmDeleteNote = async () => {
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

  const handleAiEnrichOrVision = async (note) => {
    setAiBusyId(note.id);
    try {
      const hasImg = (note.attachments || []).some((a) => (a.mime || '').startsWith('image/'));
      const res = hasImg ? await client.visionNote(note.id) : await client.enrichNote(note.id);
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      showToast(`AI 解析完成（${res.provider}${res.usedFallback ? ' · 自动切换备用' : ''}）`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setAiBusyId(null);
    }
  };

  const handleCopy = (note) => {
    navigator.clipboard?.writeText(note.content || '');
    setCopiedId(note.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const scrollToNote = (noteId) => {
    const el = noteRefs.current.get(noteId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // ---------------- 悬浮图标模式 ----------------
  if (mode === 'orb') {
    return (
      <div
        className="w-full h-full flex items-center justify-center p-2"
        onDragEnter={(e) => {
          e.preventDefault();
          onSetMode('mini');
        }}
        onDragOver={(e) => e.preventDefault()}
      >
        <button
          onClick={() => onSetMode('mini')}
          title="点击展开拾光盒小窗（拖文件经过也会自动弹开）"
          className="ag-win w-13 h-13 rounded-2xl flex items-center justify-center hover:scale-105 active:scale-95 transition relative p-2"
        >
          <BrandLogo className="w-9 h-9" />
          <span
            className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 ${
              wsStatus === 'online' ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
            style={{ borderColor: 'var(--ag-bg)' }}
          />
        </button>
      </div>
    );
  }

  const isFull = mode === 'full';
  const isAdmin = me?.user?.role === 'admin';

  return (
    <div
      className="w-full h-full p-2"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer?.files?.length) handleFilesUpload(e.dataTransfer.files);
      }}
    >
      <div className="ag-win rounded-2xl w-full h-full flex overflow-hidden relative">
        {/* 拖拽投放蒙层 */}
        {dragActive && (
          <div
            className="absolute inset-2 z-40 rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-2 pointer-events-none"
            style={{
              background: 'color-mix(in srgb, var(--ag-bg) 94%, transparent)',
              borderColor: 'var(--theme-color)'
            }}
          >
            <BrandLogo className="w-11 h-11 animate-bounce" />
            <div className="text-sm font-medium text-main">松手立即收纳进拾光盒</div>
            <div className="text-xs text-muted">
              目标：{space === 'shared' ? '家庭共享' : '个人空间'}
            </div>
          </div>
        )}

        {/* 左侧 #FAFAFA 导航栏（完整主窗口显示） */}
        {isFull && (
          <aside className="w-56 border-r ag-sidebar flex flex-col shrink-0">
            {/* 左上角拖拽品牌行 */}
            <div className="app-drag px-3.5 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrandLogo className="w-5 h-5 shrink-0" />
                <span className="text-xs font-semibold text-main">拾光盒</span>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${wsStatus === 'online' ? 'bg-emerald-500' : 'bg-amber-500'}`}
                  title={wsStatus === 'online' ? '实时同步已连接' : '正在重连...'}
                />
              </div>
              <button
                onClick={() => onSetMode('mini')}
                title="切换为右下角迷你小窗"
                className="app-no-drag p-1.5 rounded-md ag-nav-item"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 顶部快捷入口 */}
            <div className="px-2.5 space-y-1">
              <button
                onClick={() => inputRef.current?.focus()}
                className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 ag-nav-item"
                style={{ background: 'var(--ag-nav-hover)', color: 'var(--ag-text)' }}
              >
                <Plus className="w-3.5 h-3.5" /> 新建速记 / 传文件
              </button>
              <button
                onClick={() => openAdminAt('ai')}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ag-nav-item"
              >
                <Sparkles className="w-3.5 h-3.5" /> 多模型 AI 池
              </button>
              {isAdmin && (
                <button
                  onClick={() => openAdminAt('family')}
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ag-nav-item"
                >
                  <Users className="w-3.5 h-3.5" /> 家庭成员与邀请
                </button>
              )}
            </div>

            {/* 空间 */}
            <div className="px-2.5 mt-4 space-y-1">
              <div className="px-2 pb-0.5 text-[11px] text-muted">空间</div>
              <button
                onClick={() => { setSpace('private'); setActiveTag(''); }}
                className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ${
                  space === 'private' ? 'ag-nav-active' : 'ag-nav-item'
                }`}
              >
                <User className="w-3.5 h-3.5" /> 个人空间
              </button>
              <button
                onClick={() => { setSpace('shared'); setActiveTag(''); }}
                className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ${
                  space === 'shared' ? 'ag-nav-active' : 'ag-nav-item'
                }`}
              >
                <Home className="w-3.5 h-3.5" /> 家庭共享
              </button>
            </div>

            {/* 分类 */}
            <div className="px-2.5 mt-4 space-y-1">
              <div className="px-2 pb-0.5 text-[11px] text-muted">分类</div>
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
                    onClick={() => setFilterType(item.id)}
                    className={`w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ${
                      filterType === item.id ? 'ag-nav-active' : 'ag-nav-item'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {item.label}
                  </button>
                );
              })}
            </div>

            {/* 标签 */}
            <div className="px-2.5 mt-4 flex-1 overflow-y-auto space-y-1">
              <div className="px-2 text-[11px] text-muted">标签</div>
              {tags.length === 0 ? (
                <div className="px-2 text-[11px] text-muted">发消息带 #标签 自动归档</div>
              ) : (
                <div className="flex flex-wrap gap-1 px-1">
                  {tags.map((t) => (
                    <button
                      key={t.tag}
                      onClick={() => setActiveTag((cur) => (cur === t.tag ? '' : t.tag))}
                      className={`px-2 py-0.5 rounded-md text-[11px] ${
                        activeTag === t.tag ? 'ag-nav-active' : 'ag-nav-item'
                      }`}
                    >
                      #{t.tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 底部设置与退出 */}
            <div className="p-2.5 border-t ag-border space-y-1">
              <button
                onClick={() => openAdminAt('system')}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between ag-nav-item"
              >
                <span className="flex items-center gap-2">
                  <Settings className="w-3.5 h-3.5" /> 设置
                </span>
                <span className="text-[11px] text-muted">余 {formatBytes(me?.disk?.freeBytes)}</span>
              </button>
              <button
                onClick={onLogout}
                className="w-full px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 ag-nav-item hover:text-rose-500"
              >
                <LogOut className="w-3.5 h-3.5" /> 切换账号
              </button>
            </div>
          </aside>
        )}

        {/* 主内容区（#FFFFFF 背景） */}
        <div className="flex-1 flex flex-col min-w-0" style={{ background: 'var(--ag-bg)' }}>
          {/* 顶部栏 */}
          <header
            className={`app-drag px-3.5 py-2.5 border-b ag-border flex items-center justify-between gap-2 shrink-0 ${
              isFull ? '' : 'ag-sidebar'
            }`}
          >
            {isFull ? (
              <div className="flex items-center gap-1.5 text-xs min-w-0">
                <span className="text-muted">拾光盒</span>
                <span className="text-muted">/</span>
                <span className="font-medium text-main truncate">
                  {space === 'shared' ? '家庭共享' : '个人空间'}
                </span>
                {activeTag && (
                  <button
                    onClick={() => setActiveTag('')}
                    className="app-no-drag ml-1 px-1.5 py-0.5 rounded-md ag-nav-active text-[11px] inline-flex items-center gap-1"
                  >
                    #{activeTag} <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 min-w-0">
                <BrandLogo className="w-5 h-5 shrink-0" />
                <span className="text-xs font-semibold text-main shrink-0">拾光盒</span>
                <div
                  className="app-no-drag inline-flex p-0.5 rounded-lg border ag-border text-[11px] shrink-0"
                  style={{ background: 'var(--ag-bg)' }}
                >
                  <button
                    onClick={() => setSpace('private')}
                    className={`px-2 py-0.5 rounded-md whitespace-nowrap ${space === 'private' ? 'ag-nav-active' : 'ag-nav-item'}`}
                  >
                    个人空间
                  </button>
                  <button
                    onClick={() => setSpace('shared')}
                    className={`px-2 py-0.5 rounded-md whitespace-nowrap ${space === 'shared' ? 'ag-nav-active' : 'ag-nav-item'}`}
                  >
                    家庭共享
                  </button>
                </div>
              </div>
            )}

            {/* 右侧控制组：小窗仅保留「设置」「放大」「关闭」三个图标，给空间切换充足呼吸感 */}
            <div className="app-no-drag flex items-center gap-0.5 shrink-0">
              {isFull && (
                <div className="relative mr-1.5">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索记录、文件名..."
                    className="w-44 rounded-lg ag-input pl-7 pr-2.5 py-1 text-xs"
                    style={{ background: 'var(--ag-sidebar)' }}
                  />
                </div>
              )}

              <button
                onClick={handleWindowPinToggle}
                className={`p-1.5 rounded-md ${alwaysOnTop ? 'ag-nav-active' : 'ag-nav-item'}`}
                title={alwaysOnTop ? '窗口已置顶（点击取消）' : '点击置顶窗口'}
              >
                {alwaysOnTop ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
              </button>

              {!isFull && (
                <button
                  onClick={() => openAdminAt('system')}
                  className="p-1.5 rounded-md ag-nav-item"
                  title="设置与主题"
                >
                  <Settings className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                onClick={() => onSetMode(isFull ? 'mini' : 'full')}
                className="p-1.5 rounded-md ag-nav-item"
                title={isFull ? '切换为右下角迷你小窗' : '展开完整主窗口'}
              >
                {isFull ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              <button
                onClick={() => window.zdrop?.hideToTray()}
                className="p-1.5 rounded-md ag-nav-item"
                title="隐藏到托盘 (Alt+Space 随时呼出)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* 小窗搜索栏 */}
          {!isFull && (
            <div className="px-3.5 py-2 border-b ag-border shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索笔记、文件名或 #标签..."
                  className="w-full rounded-lg ag-input pl-7 pr-3 py-1 text-xs"
                  style={{ background: 'var(--ag-sidebar)' }}
                />
              </div>
            </div>
          )}

          {/* 顶部置顶专区 */}
          {pinnedNotes.length > 0 && (
            <div className="px-4 py-2 border-b ag-sidebar space-y-1 shrink-0 max-h-24 overflow-y-auto">
              {pinnedNotes.map((pn) => (
                <div
                  key={pn.id}
                  onClick={() => scrollToNote(pn.id)}
                  className="flex items-center justify-between gap-2 text-xs cursor-pointer group"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Pin className="w-3 h-3 text-amber-600 shrink-0" />
                    <span className="truncate font-medium text-main group-hover:underline">
                      {pn.content?.split('\n')[0] || pn.attachments?.[0]?.name || '置顶记录'}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleTogglePin(pn);
                    }}
                    className="px-1.5 py-0.5 rounded text-[11px] ag-nav-item shrink-0"
                  >
                    取消
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Toast & 多文件上传队列（支持单个/全部中断） */}
          {(toast || uploadTasks.length > 0) && (
            <div className="px-4 pt-2 space-y-1.5 shrink-0">
              {uploadTasks.length > 0 && (
                <div className="rounded-xl ag-bubble p-2.5 space-y-2 text-xs max-h-40 overflow-y-auto">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-main">
                      上传队列 ({uploadTasks.filter((t) => t.status === 'done').length}/{uploadTasks.length})
                    </span>
                    <div className="flex items-center gap-2">
                      {uploadTasks.some((t) => t.status === 'queued' || t.status === 'uploading') && (
                        <button onClick={cancelAllUploads} className="text-rose-500 hover:underline">
                          全部中断
                        </button>
                      )}
                      {uploadTasks.every((t) => t.status !== 'queued' && t.status !== 'uploading') && (
                        <button onClick={() => setUploadTasks([])} className="text-muted hover:text-main">
                          清空
                        </button>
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
                              : `失败`}
                          </span>
                          {(t.status === 'queued' || t.status === 'uploading') && (
                            <button
                              onClick={() => cancelUploadTask(t.id)}
                              className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 text-[10px]"
                              title="中断上传"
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
              {toast && (
                <div className="rounded-xl ag-bubble px-3 py-1.5 text-xs text-main">
                  {toast}
                </div>
              )}
            </div>
          )}

          {/* @AI 问答卡片 */}
          {aiAnswer && (
            <div className="mx-4 mt-2.5 rounded-xl ag-bubble p-3 space-y-1.5 shrink-0" style={{ borderColor: 'var(--theme-border)' }}>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--theme-color)' }}>
                  <Bot className="w-3.5 h-3.5" /> @AI：{aiAnswer.question}
                </span>
                <button onClick={() => setAiAnswer(null)} className="p-0.5 rounded ag-nav-item">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {aiAnswer.loading ? (
                <div className="text-xs text-muted animate-pulse">正在检索你的记录并思考...</div>
              ) : aiAnswer.error ? (
                <div className="text-xs text-rose-500">{aiAnswer.error}</div>
              ) : (
                <>
                  <div className="text-xs text-main whitespace-pre-wrap leading-relaxed select-text">
                    {aiAnswer.answer}
                  </div>
                  <div className="text-[11px] text-muted flex items-center gap-2 pt-0.5">
                    <span>模型：{aiAnswer.provider}</span>
                    {aiAnswer.usedFallback && <span>· 已自动切换备用模型</span>}
                    <span>· 引用 {aiAnswer.references?.length || 0} 条记录</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* 消息流（精确 #FEFEFE/#EDEDED 气泡 + #F5F5F5 文件悬停） */}
          <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-2.5">
            {notes.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-muted px-6 gap-2.5">
                <BrandLogo className="w-10 h-10 opacity-85" />
                <div className="text-xs font-medium text-sub">
                  拖文件到这里，或直接发消息 / Ctrl+V 粘贴截图
                </div>
                <div className="text-[11px] text-muted">
                  支持 #标签、- [ ] 待办清单，输入 <span style={{ color: 'var(--theme-color)' }}>@AI 问题</span> 检索个人知识库
                </div>
              </div>
            ) : (
              notes.map((note) => {
                const isEditing = editingId === note.id;
                return (
                  <div
                    key={note.id}
                    ref={(el) => {
                      if (el) noteRefs.current.set(note.id, el);
                      else noteRefs.current.delete(note.id);
                    }}
                    className="animate-msg ag-bubble rounded-xl p-3.5 group"
                  >
                    {/* 正文或编辑框（内容置顶，第一眼直达主体） */}
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="w-full rounded-lg ag-input p-2 text-xs"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button onClick={() => setEditingId(null)} className="px-2.5 py-1 rounded-lg ag-nav-item text-xs">
                            取消
                          </button>
                          <button onClick={() => handleSaveEdit(note.id)} className="px-2.5 py-1 rounded-lg ag-send-btn text-xs">
                            保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      renderContentWithTodos(note.content, (idx, checked) => handleToggleTodo(note, idx, checked))
                    )}

                    {/* 附件列表（紧跟正文，鼠标悬停 #F5F5F5） */}
                    {note.attachments?.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {note.attachments.map((att, idx) => {
                          const isImg = (att.mime || '').startsWith('image/');
                          const isVid = (att.mime || '').startsWith('video/');
                          const inlineUrl = client.getFileUrl(att.path, { inline: true });
                          const dlUrl = client.getFileUrl(att.path, { inline: false });
                          return (
                            <div key={idx} className="rounded-xl overflow-hidden ag-file-row">
                              {isImg && (
                                <img src={inlineUrl} alt={att.name} className="max-h-52 w-full object-cover" />
                              )}
                              {isVid && <video src={inlineUrl} controls className="max-h-52 w-full bg-black" />}
                              <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                                    style={{ background: 'var(--theme-soft)', color: 'var(--theme-color)' }}
                                  >
                                    <Paperclip className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-medium text-main truncate">{att.name}</div>
                                    <div className="text-[11px] text-muted">{formatBytes(att.size)}</div>
                                  </div>
                                </div>
                                <a
                                  href={dlUrl}
                                  download={att.name}
                                  className="px-2 py-1 rounded-md ag-nav-item inline-flex items-center gap-1 text-[11px] shrink-0"
                                  title="下载文件"
                                >
                                  <Download className="w-3 h-3" /> 下载
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* AI 摘要 */}
                    {note.aiSummary && (
                      <div className="mt-2.5 px-3 py-2 rounded-xl border ag-sidebar text-xs text-sub flex items-start gap-2">
                        <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: 'var(--theme-color)' }} />
                        <span>{note.aiSummary}</span>
                      </div>
                    )}

                    {/* 底部极简元信息与操作栏（Antigravity 同款底栏布局） */}
                    <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t ag-border/60">
                      <div className="flex items-center gap-1.5 text-[11px] text-muted min-w-0">
                        {space === 'shared' && (
                          <>
                            <span className="font-medium text-main truncate">{note.author}</span>
                            <span>·</span>
                          </>
                        )}
                        <span>{formatTime(note.time)}</span>
                        {note.pinned && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-500/12 text-amber-600 text-[10px] font-medium">
                            已置顶
                          </span>
                        )}
                        {note.noAI && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-500/12 text-rose-600 text-[10px] font-medium">
                            绝密
                          </span>
                        )}
                      </div>

                      <div className="opacity-65 group-hover:opacity-100 flex items-center gap-0.5 transition">
                        <button onClick={() => handleCopy(note)} className="p-1 rounded-md ag-nav-item" title="复制">
                          {copiedId === note.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => {
                            setEditingId(note.id);
                            setEditingText(note.content || '');
                          }}
                          className="p-1 rounded-md ag-nav-item"
                          title="编辑"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleTogglePin(note)}
                          className={`p-1 rounded-md ag-nav-item ${note.pinned ? 'text-amber-600' : ''}`}
                          title={note.pinned ? '取消置顶' : '置顶'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        {!note.noAI && (
                          <button
                            onClick={() => handleAiEnrichOrVision(note)}
                            disabled={aiBusyId === note.id}
                            className="p-1 rounded-md ag-nav-item"
                            style={{ color: 'var(--theme-color)' }}
                            title="AI 自动摘要 / 图片识图"
                          >
                            <Sparkles className={`w-3.5 h-3.5 ${aiBusyId === note.id ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                        <button
                          onClick={() => requestDeleteNote(note)}
                          className="p-1 rounded-md ag-nav-item hover:text-rose-500"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {/* 底部 20px 圆角主题色柔光输入盒 + 主题色圆形发送按钮 */}
          <div className={`${isFull ? 'px-5 pb-4 pt-2' : 'p-3'} shrink-0`}>
            <div className="ag-composer px-3.5 pt-2.5 pb-2">
              <textarea
                ref={inputRef}
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendText();
                  }
                }}
                placeholder="输入消息、#标签，@AI 检索，或直接拖入文件 / Ctrl+V 贴图..."
                className="w-full bg-transparent text-xs text-main resize-none focus:outline-none leading-relaxed select-text"
              />

              <div className="flex items-center justify-between gap-2 pt-1.5">
                {/* 左侧核心高频工具：传文件 / 发图片 / 待办清单 / #标签 / @AI */}
                <div className="flex items-center gap-0.5 text-xs text-sub">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleFilesUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      handleFilesUpload(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 rounded-lg ag-nav-item"
                    title="上传文件（>8MB 自动分片）"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="p-1.5 rounded-lg ag-nav-item"
                    title="发送图片（也支持 Ctrl+V 直接粘贴截图）"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInput((v) => (v ? `${v}\n- [ ] ` : '- [ ] '));
                      inputRef.current?.focus();
                    }}
                    className="p-1.5 rounded-lg ag-nav-item"
                    title="插入待办清单 (- [ ])"
                  >
                    <CheckSquare className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInput((v) => (v && !v.endsWith(' ') && !v.endsWith('\n') ? `${v} #` : `${v}#`));
                      inputRef.current?.focus();
                    }}
                    className="p-1.5 rounded-lg ag-nav-item"
                    title="添加 #标签"
                  >
                    <Hash className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInput((v) => (v.startsWith('@AI ') ? v : `@AI ${v}`));
                      inputRef.current?.focus();
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      handleCycleModel();
                    }}
                    className="px-1.5 py-1 rounded-lg ag-nav-item inline-flex items-center gap-1 text-[11px]"
                    title={
                      activeProvider
                        ? `左键插入 @AI 提问 · 右键切换模型（当前：${activeProvider.name}）`
                        : '点击插入 @AI 提问（可在设置中配置大模型）'
                    }
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--theme-color)' }} />
                    <span>AI</span>
                  </button>
                </div>

                {/* 右侧：绝密隐私开关 + 主题色圆形发送按钮 */}
                <div className="flex items-center gap-1.5 text-xs text-sub shrink-0">
                  <button
                    type="button"
                    onClick={() => setNoAI((v) => !v)}
                    className="px-2 py-1 rounded-lg ag-nav-item inline-flex items-center gap-1 text-[11px]"
                    style={noAI ? { background: 'rgba(225,29,72,0.10)', color: '#E11D48' } : undefined}
                    title="开启后该条记录标记为绝密，永不发送给外部大模型"
                  >
                    <Lock className="w-3 h-3" />
                    <span>{noAI ? '绝密中' : '绝密'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSendText}
                    disabled={sending || !input.trim()}
                    title="发送 (Enter)"
                    className="ag-send-btn w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 删除二次确认弹窗（默认勾选同时删除对应文件） */}
        {deleteTarget && (
          <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="ag-win rounded-2xl w-full max-w-sm p-4 space-y-3.5 text-xs">
              <div className="text-sm font-semibold text-main">确认删除这条记录？</div>
              <div className="rounded-xl ag-sidebar border ag-border p-2.5 text-sub line-clamp-3 break-all">
                {deleteTarget.content || deleteTarget.attachments?.[0]?.name || '选中的记录'}
              </div>
              {deleteTarget.attachments?.length > 0 && (
                <label className="flex items-center gap-2 cursor-pointer text-main select-none">
                  <input
                    type="checkbox"
                    checked={deleteWithFiles}
                    onChange={(e) => setDeleteWithFiles(e.target.checked)}
                    className="w-4 h-4 rounded"
                    style={{ accentColor: 'var(--theme-color)' }}
                  />
                  <span>同时删除极空间中对应的原始文件 ({deleteTarget.attachments.length} 个)</span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleting}
                  className="px-3 py-1.5 rounded-lg ag-nav-item"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteNote}
                  disabled={deleting}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-medium disabled:opacity-50"
                >
                  {deleting ? '正在删除...' : '确认删除'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 完整 3 标签设置与管理中心弹窗 */}
        {showAdmin && (
            <AdminModal
            client={client}
            me={me}
            initialTab={adminInitialTab}
            colorMode={colorMode}
            theme={theme}
            connectionConfig={connectionConfig}
            routeKind={routeKind}
            onUpdateRoutes={onUpdateRoutes}
            onChangeColorMode={onChangeColorMode}
            onChangeTheme={onChangeTheme}
            onAiStateChanged={setAiState}
            onClose={() => setShowAdmin(false)}
            onProfileUpdated={onProfileUpdated}
          />
        )}
      </div>
    </div>
  );
}
