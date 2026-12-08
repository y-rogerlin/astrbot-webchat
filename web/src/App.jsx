import { useCallback, useEffect, useRef, useState } from 'react';
import Login from './components/Login';
import ChangePassword from './components/ChangePassword';
import ChatHeader from './components/ChatHeader';
import MessageList from './components/MessageList';
import Composer from './components/Composer';
import SessionList from './components/SessionList';
import SessionEditor from './components/SessionEditor';
import Shell from './components/Shell';
import WelcomePage from './components/WelcomePage';
import LogsPage from './components/LogsPage';
import SettingsPage from './components/SettingsPage';
import { apiFetch, decodeFrame, encodeFrame, handshakeMs, resetChannel, socketUrl } from './lib/secure';
import Toast from './components/Toast';
import Lightbox from './components/Lightbox';
import MessageActions from './components/MessageActions';
import TextSelectSheet from './components/TextSelectSheet';
import useViewportHeight from './lib/useViewportHeight';
import { previewText } from './lib/format';
import { copyText, messageText } from './lib/clipboard';
import { readCache, writeCache, clearCaches } from './lib/cache';

const EMPTY_THEME = {
  background: null,
  bot_avatar: null,
  user_avatar: null,
  bot_name: '机器人',
};

const BOOT_AT = typeof performance !== 'undefined' ? performance.now() : 0;

function markBoot(stage) {
  if (typeof window === 'undefined') return;
  const boot = window.__wcBoot || {};
  boot[stage] = Math.round(performance.now() - BOOT_AT);
  boot.handshakeMs = handshakeMs();
  window.__wcBoot = boot;
}

const ROUTES = ['/', '/chat', '/logs', '/settings'];

function normalizePath(pathname) {
  return ROUTES.includes(pathname) ? pathname : '/';
}

export default function App() {
  const [authState, setAuthState] = useState('loading');
  const [path, setPath] = useState(() => normalizePath(window.location.pathname));
  const [chatView, setChatView] = useState('list');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [version, setVersion] = useState('');
  const [username, setUsername] = useState('webchat');
  const [pendingPassword, setPendingPassword] = useState('');
  const [pendingUser, setPendingUser] = useState('webchat');
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState(0);
  const [me, setMe] = useState({ id: '', name: '网页用户' });
  const [bot, setBot] = useState({ id: '', name: '机器人' });
  const [theme, setTheme] = useState(EMPTY_THEME);
  const [messages, setMessages] = useState([]);
  const [upstream, setUpstream] = useState(false);
  const [connState, setConnState] = useState('connecting');
  const [typing, setTyping] = useState(false);
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains('dark')
  );
  const [quote, setQuote] = useState(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorSession, setEditorSession] = useState(null);
  const [menuMessage, setMenuMessage] = useState(null);
  const [textMessage, setTextMessage] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [toast, setToast] = useState('');
  const [lightbox, setLightbox] = useState('');

  // 键盘避让：把可视区域同步到 --app-height / --app-top
  useViewportHeight();

  const wsRef = useRef(null);
  const reconnectTimer = useRef(null);
  const delayRef = useRef(1000);
  const toastTimer = useRef(null);
  const readTimer = useRef(null);
  const activeRef = useRef(0);
  const chatViewRef = useRef('list');

  const showToast = useCallback((text) => {
    if (!text) return;
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3000);
  }, []);

  const applyTheme = useCallback((next) => {
    if (!next) return;
    setTheme((prev) => ({ ...prev, ...next }));
    if (next.bot_name) {
      setBot((prev) => ({ ...prev, name: next.bot_name }));
    }
  }, []);

  const navigate = useCallback((to) => {
    const next = normalizePath(to);
    if (window.location.pathname !== next) {
      window.history.pushState({}, '', next);
    }
    setPath(next);
    setDrawerOpen(false);
    if (next !== '/chat') {
      chatViewRef.current = 'list';
      setChatView('list');
    }
  }, []);

  const showConversation = useCallback((value) => {
    chatViewRef.current = value;
    setChatView(value);
  }, []);

  const markRead = useCallback(async (id) => {
    if (!id) return;
    try {
      const response = await apiFetch(`/api/sessions/${id}/read`, { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (data.ok && Array.isArray(data.sessions)) setSessions(data.sessions);
    } catch (error) {
      /* 下次打开会话时会再标记 */
    }
  }, []);

  const applySessions = useCallback((data) => {
    if (!data) return;
    if (Array.isArray(data.sessions)) setSessions(data.sessions);
    const active = Number(data.active || 0);
    if (active && active !== activeRef.current) {
      activeRef.current = active;
      setActiveId(active);
      if (chatViewRef.current === 'conversation') {
        apiFetch(`/api/messages?session=${active}`, { cache: 'no-store' })
          .then((response) => response.json())
          .then((payload) => {
            setMessages(Array.isArray(payload?.messages) ? payload.messages : []);
          })
          .catch(() => {});
        apiFetch('/api/me', { cache: 'no-store' })
          .then((response) => response.json())
          .then((payload) => {
            if (payload?.authenticated) {
              setMe(payload.me || { id: '', name: '' });
              setBot(payload.bot || { id: '', name: '机器人' });
              setUpstream(Boolean(payload.upstream));
            }
          })
          .catch(() => {});
      }
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('webchat-dark', dark ? '1' : '0');
    if (window.AstrBotApp && window.AstrBotApp.setDarkMode) {
      window.AstrBotApp.setDarkMode(dark);
    }
  }, [dark]);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/me', { cache: 'no-store' })
      .then((response) => response.json())
      .then((data) => {
        if (cancelled) return;
        if (data.authenticated) {
          setMe(data.me || { id: '', name: '网页用户' });
          setBot(data.bot || { id: '', name: '机器人' });
          setTheme({ ...EMPTY_THEME, ...(data.theme || {}) });
          setSessions(Array.isArray(data.sessions) ? data.sessions : []);
          setVersion(data.version || '');
          activeRef.current = Number(data.active || 0);
          setActiveId(activeRef.current);
          setAuthState('chat');
        } else {
          setAuthState('login');
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState('login');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 浏览器/安卓返回键：回到上一个路由，并把聊天从对话退回列表
  useEffect(() => {
    const onPop = () => {
      setPath(normalizePath(window.location.pathname));
      showConversation('list');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [showConversation]);

  const openSession = useCallback(
    async (id) => {
      const cached = readCache(id);
      if (cached.length) {
        setMessages(cached);
      }
      try {
        const response = await apiFetch(`/api/sessions/${id}/activate`, {
          method: 'POST',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          showToast(data.error || '打开会话失败');
          return;
        }
        activeRef.current = id;
        setActiveId(id);
        setMe(data.me || { id: '', name: '' });
        setBot(data.bot || { id: '', name: '机器人' });
        setUpstream(Boolean(data.upstream));
        setConnState(
          data.state || (data.upstream ? 'online' : 'connecting')
        );
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        writeCache(id, Array.isArray(data.messages) ? data.messages : []);
        setTyping(false);
        setQuote(null);
        setSelectMode(false);
        setSelectedIds([]);
        setSessions((prev) =>
          prev.map((item) => (item.id === id ? { ...item, unread: 0 } : item))
        );
        showConversation('conversation');
        window.history.pushState({ chat: 'conversation' }, '', '/chat');
        setPath('/chat');
        markRead(id);
      } catch (error) {
        showToast('打开会话失败，请重试');
      }
    },
    [markRead, showConversation, showToast]
  );

  const goBack = useCallback(() => {
    setSelectMode(false);
    setSelectedIds([]);
    if (window.history.state && window.history.state.chat === 'conversation') {
      window.history.back();
    } else {
      showConversation('list');
    }
  }, [showConversation]);

  useEffect(() => {
    if (authState !== 'chat') return undefined;

    let stopped = false;
    let socket = null;

    const handleServerMessage = (payload) => {
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'init') {
        if (Array.isArray(payload.sessions)) setSessions(payload.sessions);
        activeRef.current = Number(payload.active || 0);
        setActiveId(activeRef.current);
        if (payload.me) setMe(payload.me);
        if (payload.bot) setBot(payload.bot);
        if (payload.theme) setTheme({ ...EMPTY_THEME, ...payload.theme });
        setUpstream(Boolean(payload.upstream));
        setConnState(
          payload.state || (payload.upstream ? 'online' : 'connecting')
        );
        if (chatViewRef.current === 'conversation') {
          setMessages(Array.isArray(payload.messages) ? payload.messages : []);
        }
        setTyping(Boolean(payload.typing));
        markBoot('wsReady');
        return;
      }

      if (payload.type === 'sessions') {
        applySessions(payload);
        return;
      }

      if (payload.type === 'theme') {
        applyTheme(payload.theme);
        return;
      }

      if (payload.type === 'message_updated' && payload.message) {
        if (
          payload.session_id === undefined ||
          Number(payload.session_id) === activeRef.current
        ) {
          const updated = payload.message;
          setMessages((prev) => {
            const next = prev.map((item) =>
              item.id === updated.id ? updated : item
            );
            writeCache(activeRef.current, next);
            return next;
          });
        }
        return;
      }

      if (payload.type === 'message_deleted') {
        const ids = Array.isArray(payload.ids) ? payload.ids : [];
        if (
          payload.session_id === undefined ||
          Number(payload.session_id) === activeRef.current
        ) {
          setMessages((prev) => {
            const next = prev.filter((item) => !ids.includes(item.id));
            writeCache(activeRef.current, next);
            return next;
          });
        }
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
        return;
      }

      if (payload.type === 'message' && payload.message) {
        const message = payload.message;
        const sid = Number(payload.session_id ?? message.session_id);
        const isActive = sid === activeRef.current;
        setSessions((prev) =>
          prev.map((item) => {
            if (item.id !== sid) return item;
            const inChat =
              isActive && chatViewRef.current === 'conversation';
            const unread = inChat
              ? 0
              : message.direction === 'bot'
                ? (item.unread || 0) + 1
                : item.unread || 0;
            return {
              ...item,
              unread,
              last: {
                text: previewText(message.segments) || '[消息]',
                time: message.time,
                direction: message.direction,
              },
            };
          })
        );
        if (isActive) {
          setMessages((prev) => {
            const next = prev.some((item) => item.id === message.id)
              ? prev
              : [...prev, message];
            writeCache(sid, next);
            return next;
          });
          if (message.direction === 'bot') {
            setTyping(false);
            if (chatViewRef.current === 'conversation') {
              clearTimeout(readTimer.current);
              readTimer.current = setTimeout(() => markRead(sid), 800);
            }
          }
        }
        return;
      }

      if (
        payload.session_id !== undefined &&
        Number(payload.session_id) !== activeRef.current
      ) {
        if (payload.type === 'status') {
          const target = Number(payload.session_id);
          setSessions((prev) =>
            prev.map((item) =>
              item.id === target
                ? {
                    ...item,
                    upstream: Boolean(payload.upstream),
                    state: payload.state || item.state,
                  }
                : item
            )
          );
        }
        return;
      }

      if (payload.type === 'message_status') {
        setMessages((prev) => {
          const next = prev.map((item) =>
            item.id === payload.id ? { ...item, status: payload.status } : item
          );
          writeCache(activeRef.current, next);
          return next;
        });
        return;
      }

      if (payload.type === 'status') {
        setUpstream(Boolean(payload.upstream));
        setConnState(
          payload.state || (payload.upstream ? 'online' : 'connecting')
        );
        setSessions((prev) =>
          prev.map((item) =>
            item.id === Number(payload.session_id)
              ? {
                  ...item,
                  upstream: Boolean(payload.upstream),
                  state: payload.state || item.state,
                }
              : item
          )
        );
        return;
      }

      if (payload.type === 'typing') {
        setTyping(Boolean(payload.value));
        return;
      }

      if (payload.type === 'error') {
        showToast(payload.message || '操作失败');
      }
    };

    const open = async () => {
      let url;
      try {
        url = await socketUrl();
      } catch (error) {
        if (!stopped) {
          reconnectTimer.current = setTimeout(open, delayRef.current);
          delayRef.current = Math.min(delayRef.current * 2, 15000);
        }
        return;
      }
      if (stopped) return;
      socket = new WebSocket(url);
      wsRef.current = socket;
      let opened = false;

      socket.addEventListener('open', () => {
        opened = true;
        delayRef.current = 1000;
      });

      socket.addEventListener('message', (event) => {
        const payload = decodeFrame(event.data);
        if (payload) handleServerMessage(payload);
      });

      socket.addEventListener('close', () => {
        if (stopped) return;
        // The channel may be unknown to the server after a restart; drop it so
        // the next attempt performs a fresh handshake instead of looping.
        if (!opened) resetChannel();
        setUpstream(false);
        if (wsRef.current === socket) wsRef.current = null;
        reconnectTimer.current = setTimeout(open, delayRef.current);
        delayRef.current = Math.min(delayRef.current * 2, 15000);
      });

      socket.addEventListener('error', () => {
        /* close handler reconnects */
      });
    };

    open();

    return () => {
      stopped = true;
      clearTimeout(reconnectTimer.current);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      wsRef.current = null;
    };
  }, [authState, applySessions, applyTheme, markRead, showToast]);

  const enterApp = useCallback(async () => {
    const meResponse = await apiFetch('/api/me', { cache: 'no-store' });
    const meData = await meResponse.json();
    if (!meData.authenticated) throw new Error('登录状态异常');
    setMe(meData.me || { id: '', name: '' });
    setBot(meData.bot || { id: '', name: '机器人' });
    setTheme({ ...EMPTY_THEME, ...(meData.theme || {}) });
    setSessions(Array.isArray(meData.sessions) ? meData.sessions : []);
    setVersion(meData.version || '');
    if (meData.username) setUsername(meData.username);
    activeRef.current = Number(meData.active || 0);
    setActiveId(activeRef.current);
    setAuthState('chat');
    markBoot('meDone');
  }, []);

  const login = useCallback(
    async (name, password) => {
      const response = await apiFetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: name, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || '用户名或密码错误');
      }
      if (data.must_change) {
        setPendingPassword(password);
        setPendingUser(name);
        setAuthState('change-password');
        return;
      }
      await enterApp();
    },
    [enterApp]
  );

  const completePasswordChange = useCallback(
    async (next) => {
      const response = await apiFetch('/api/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: pendingPassword, next }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        throw new Error(data.error || '修改失败');
      }
      setPendingPassword('');
      await enterApp();
    },
    [enterApp, pendingPassword]
  );

  const logout = async () => {
    try {
      await apiFetch('/api/logout', { method: 'POST' });
    } catch (error) {
      /* ignore */
    }
    setAuthState('login');
    clearCaches();
    setMessages([]);
    setUpstream(false);
    setTyping(false);
    setQuote(null);
    setEditorOpen(false);
    setTheme(EMPTY_THEME);
    setBot({ id: '', name: '机器人' });
    setSessions([]);
    activeRef.current = 0;
    setActiveId(0);
    setPendingPassword('');
    setPendingUser('webchat');
    showConversation('list');
    navigate('/');
    if (wsRef.current) wsRef.current.close();
  };

  const send = ({ text, images, quoteId }) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      showToast('连接断开，正在重连');
      return false;
    }
    socket.send(
      encodeFrame({
        type: 'send',
        session_id: activeRef.current,
        text: text || '',
        images: images || [],
        quote_id: quoteId || '',
      })
    );
    return true;
  };

  const retry = (id) => {
    const socket = wsRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      showToast('连接断开，无法重发');
      return;
    }
    socket.send(encodeFrame({ type: 'retry', id }));
    showToast('正在重发…');
  };

  const uploadImage = async (file) => {
    const form = new FormData();
    form.append('file', file, file.name || 'image');
    try {
      const response = await apiFetch('/api/upload', { method: 'POST', body: form });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok) {
        return { name: data.name, url: data.url };
      }
      showToast(data.error || '图片上传失败');
      return null;
    } catch (error) {
      showToast('图片上传失败');
      return null;
    }
  };

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelectedIds([]);
  }, []);

  const toggleSelect = useCallback((id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]
    );
  }, []);

  const copyMessage = useCallback(
    async (message) => {
      // A trimmed selection wins over the whole message (QQ-style select-then-copy).
      const selected = window.getSelection?.()?.toString().trim();
      const text = selected || messageText(message.segments);
      if (!text) {
        showToast('这条消息没有可复制的文字');
        return;
      }
      const ok = await copyText(text);
      showToast(ok ? '已复制' : '复制失败');
    },
    [showToast]
  );

  const recallMessage = useCallback(
    async (message) => {
      try {
        const response = await apiFetch(`/api/messages/${message.id}/recall`, {
          method: 'POST',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          showToast(data.error || '撤回失败');
          return;
        }
        setMessages((prev) =>
          prev.map((item) => (item.id === message.id ? data.message : item))
        );
        showToast('已撤回');
      } catch (error) {
        showToast('撤回失败，请重试');
      }
    },
    [showToast]
  );

  const deleteMessage = useCallback(
    async (message) => {
      if (!window.confirm('删除后只影响本地记录，AstrBot 里仍会保留。确定删除？')) {
        return;
      }
      try {
        const response = await apiFetch(`/api/messages/${message.id}`, {
          method: 'DELETE',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) {
          showToast(data.error || '删除失败');
          return;
        }
        setMessages((prev) => {
          const next = prev.filter((item) => item.id !== message.id);
          writeCache(activeRef.current, next);
          return next;
        });
        showToast('已删除');
      } catch (error) {
        showToast('删除失败，请重试');
      }
    },
    [showToast]
  );

  const copySelected = useCallback(async () => {
    if (!selectedIds.length) {
      showToast('还没有选中消息');
      return;
    }
    const texts = messages
      .filter((item) => selectedIds.includes(item.id))
      .map((item) => messageText(item.segments))
      .filter(Boolean);
    if (!texts.length) {
      showToast('选中的消息没有文字');
      return;
    }
    const ok = await copyText(texts.join('\n'));
    showToast(ok ? `已复制 ${texts.length} 条` : '复制失败');
  }, [messages, selectedIds, showToast]);

  const deleteSelected = useCallback(async () => {
    if (!selectedIds.length) return;
    if (
      !window.confirm(
        `确定删除选中的 ${selectedIds.length} 条消息？只影响本地记录，AstrBot 里仍会保留。`
      )
    ) {
      return;
    }
    try {
      const response = await apiFetch('/api/messages/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        showToast(data.error || '删除失败');
        return;
      }
      const removed = new Set(selectedIds);
      setMessages((prev) => {
        const next = prev.filter((item) => !removed.has(item.id));
        writeCache(activeRef.current, next);
        return next;
      });
      showToast(`已删除 ${selectedIds.length} 条`);
      exitSelect();
    } catch (error) {
      showToast('删除失败，请重试');
    }
  }, [exitSelect, selectedIds, showToast]);

  const handleMenuAction = useCallback(
    (action, message) => {
      setMenuMessage(null);
      if (action === 'copy') copyMessage(message);
      else if (action === 'select-text') setTextMessage(message);
      else if (action === 'quote') setQuote(message);
      else if (action === 'recall') recallMessage(message);
      else if (action === 'delete') deleteMessage(message);
      else if (action === 'multi') {
        setSelectMode(true);
        setSelectedIds([message.id]);
      }
    },
    [copyMessage, deleteMessage, recallMessage]
  );

  const openMessageMenu = useCallback(
    (message, rect) => {
      if (selectMode) return;
      setMenuMessage({ message, rect });
    },
    [selectMode]
  );

  const frameClass =
    'app-frame fixed inset-x-0 mx-auto flex w-full max-w-[480px] flex-col overflow-hidden bg-[#F2F3F5] dark:bg-[#1B1B1F] sm:border-x sm:border-[#E5E5E5] sm:dark:border-[#2C2C30] md:max-w-[1100px] md:flex-row md:shadow-[0_0_60px_rgba(0,0,0,0.08)] lg:max-w-[1440px]';

  if (authState === 'loading') {
    return (
      <div className={frameClass}>
        <div className="flex flex-1 items-center justify-center text-[13px] text-[#999] dark:text-[#777]">
          加载中…
        </div>
      </div>
    );
  }

  if (authState === 'login') {
    return (
      <div className={frameClass}>
        <Login onLogin={login} />
      </div>
    );
  }

  if (authState === 'change-password') {
    return (
      <div className={frameClass}>
        <ChangePassword
          username={pendingUser || username}
          onSubmit={completePasswordChange}
          onCancel={logout}
        />
      </div>
    );
  }

  const activeSession = sessions.find((item) => item.id === activeId) || null;
  const chatTheme = {
    ...theme,
    bot_avatar: activeSession?.avatar || theme.bot_avatar,
    user_avatar: activeSession?.user_avatar || theme.user_avatar,
  };
  const conversation = chatView === 'conversation';

  const chatPage = (
    <div className="flex min-h-0 flex-1">
      <div
        className={[
          'min-h-0 flex-col bg-white dark:bg-[#1B1B1F]',
          conversation
            ? 'hidden md:flex md:w-[340px] md:shrink-0 md:border-r md:border-[#E5E5E5] dark:md:border-[#2C2C30] lg:w-[380px]'
            : 'flex flex-1 md:flex-none md:w-[340px] md:shrink-0 md:border-r md:border-[#E5E5E5] dark:md:border-[#2C2C30] lg:w-[380px]',
        ].join(' ')}
      >
        <SessionList
          sessions={sessions}
          theme={theme}
          onOpen={openSession}
          onOpenMenu={() => setDrawerOpen(true)}
          onCreate={() => {
            setEditorSession(null);
            setEditorOpen(true);
          }}
        />
      </div>

      <div
        className={[
          'min-h-0 flex-1 flex-col',
          conversation ? 'flex' : 'hidden md:flex',
        ].join(' ')}
      >
        {conversation ? (
          <>
            {selectMode ? (
              <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-[#E5E5E5] bg-white px-3 dark:border-[#2C2C30] dark:bg-[#1F1F23] lg:h-[56px]">
                <button
                  type="button"
                  onClick={exitSelect}
                  className="text-[13px] text-[#12B7F5]"
                >
                  取消
                </button>
                <span className="text-[15px] font-medium text-[#1F2329] dark:text-[#F2F3F5]">
                  已选 {selectedIds.length} 条
                </span>
              </header>
            ) : (
              <ChatHeader
                bot={bot}
                state={connState}
                upstream={upstream}
                onBack={goBack}
                onOpenSettings={() => {
                  setEditorSession(activeSession);
                  setEditorOpen(true);
                }}
              />
            )}
            <MessageList
              messages={messages}
              theme={chatTheme}
              typing={typing}
              dark={dark}
              onQuote={setQuote}
              onLightbox={setLightbox}
              onRetry={retry}
              onMenu={openMessageMenu}
              menuMessageId={menuMessage ? menuMessage.message.id : 0}
              selectMode={selectMode}
              selectedIds={new Set(selectedIds)}
              onToggleSelect={toggleSelect}
            />
            {selectMode ? (
              <footer className="flex shrink-0 items-center gap-2 border-t border-[#E5E5E5] bg-white px-3 pb-[calc(8px_+_var(--safe-bottom))] pt-2 dark:border-[#2C2C30] dark:bg-[#1F1F23]">
                <button
                  type="button"
                  onClick={copySelected}
                  className="h-10 flex-1 rounded-lg bg-[#F0F1F5] text-[14px] text-[#333] dark:bg-[#2C2C30] dark:text-[#DDD]"
                >
                  复制
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  disabled={!selectedIds.length}
                  className="h-10 flex-1 rounded-lg bg-[#FFF0F0] text-[14px] text-[#E5484D] disabled:opacity-40 dark:bg-[#3A2527]"
                >
                  删除
                </button>
              </footer>
            ) : (
              <Composer
                onSend={send}
                onUploadImage={uploadImage}
                onToast={showToast}
                quote={quote}
                onClearQuote={() => setQuote(null)}
              />
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center bg-[#F2F3F5] text-[13px] text-[#999] dark:bg-[#1B1B1F] dark:text-[#777]">
            选择一个会话开始聊天
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="fixed inset-0 bg-[#F2F3F5] dark:bg-[#1B1B1F]" aria-hidden="true" />
      <div className={frameClass}>
        <Shell
          path={path}
          onNavigate={navigate}
          drawerOpen={drawerOpen}
          onCloseDrawer={() => setDrawerOpen(false)}
        >
          {path === '/' ? (
            <WelcomePage
              version={version}
              upstream={upstream}
              sessions={sessions}
              me={me}
              bot={bot}
              onOpenMenu={() => setDrawerOpen(true)}
              onNavigate={navigate}
            />
          ) : null}
          {path === '/logs' ? (
            <LogsPage onOpenMenu={() => setDrawerOpen(true)} />
          ) : null}
          {path === '/chat' ? chatPage : null}
          {path === '/settings' ? (
            <SettingsPage
              theme={theme}
              dark={dark}
              version={version}
              onToggleDark={() => setDark((value) => !value)}
              onTheme={applyTheme}
              onToast={showToast}
              onLogout={logout}
              onOpenMenu={() => setDrawerOpen(true)}
            />
          ) : null}
        </Shell>
      </div>

      <SessionEditor
        open={editorOpen}
        session={
          editorSession
            ? sessions.find((item) => item.id === editorSession.id) || editorSession
            : null
        }
        onClose={() => setEditorOpen(false)}
        onSaved={applySessions}
        onToast={showToast}
      />

      <MessageActions
        state={menuMessage}
        onClose={() => setMenuMessage(null)}
        onAction={handleMenuAction}
      />
      <TextSelectSheet
        message={textMessage}
        onClose={() => setTextMessage(null)}
        onToast={showToast}
      />

      <Toast text={toast} />
      <Lightbox url={lightbox} onClose={() => setLightbox('')} />
    </>
  );
}
