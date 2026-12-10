import React, { createContext, useContext, useEffect, useState } from 'react';
import { Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom';
import useMediaQuery from './hooks/useMediaQuery.js';
import Icon from './components/Icons.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { api } from './api.js';
import Sidebar from './components/Sidebar.jsx';
import ChatsPage from './pages/ChatsPage.jsx';
import Characters from './pages/Characters.jsx';
import Chat from './pages/Chat.jsx';
import Editor from './pages/Editor.jsx';
import Memory from './pages/Memory.jsx';
import Lorebook from './pages/Lorebook.jsx';
import Import from './pages/Import.jsx';
import Settings from './pages/Settings.jsx';
import CardAI from './pages/CardAI.jsx';

const ThemeCtx = createContext({ theme: 'light', toggle: () => {} });
export const useTheme = () => useContext(ThemeCtx);

function EmptyChat() {
  const navigate = useNavigate();
  return (
    <div className="empty">
      <div className="empty-icon">🎭</div>
      <div className="empty-title">选择一个角色开始聊天</div>
      <div style={{ color: 'var(--ink-faint)', maxWidth: 320 }}>在左侧列表中点击任意角色进入对话，或点击下方按钮新建角色。</div>
      <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => navigate('/editor')}><Icon name="plus" size={16} /> 新建角色</button>
    </div>
  );
}

function MobileTabBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = (p) => pathname === p || pathname.startsWith(p + '/');
  const items = [
    { to: '/', icon: 'chat', label: '消息' },
    { to: '/characters', icon: 'spark', label: '角色' },
    { to: '/settings', icon: 'settings', label: '我' },
  ];
  // 聊天页不显示底部 tab
  if (pathname.startsWith('/chat/')) return null;
  return (
    <nav className="tabbar">
      {items.map((it) => (
        <button key={it.to} className={`tab-item ${active(it.to) ? 'active' : ''}`} onClick={() => navigate(it.to)}>
          <Icon name={it.icon} size={22} />
          <span>{it.label}</span>
        </button>
      ))}
    </nav>
  );
}

// /editor 与 /editor/:id 共用同一个 <Editor> 组件。若不加以区分，React 在两条路由间
// 切换时不会卸载/重挂载组件，导致表单 state 在“新建角色”与“编辑角色”之间泄漏。
// 用 key 把它们当成两个独立实例，确保切换时干净重挂载。
function EditorRoute() {
  const { id } = useParams();
  return <Editor key={id ?? 'new'} />;
}

export default function App() {
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'light');
  // 桌面应用（Electron）或带 ?desktop=1 时强制分栏布局，不做响应式降级
  const [desktopForced] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('desktop') === '1' || window?.maskDesktop?.platform === 'desktop';
  });
  const isMobile = useMediaQuery('(max-width: 767px)') && !desktopForced;
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('theme', theme);
    if (desktopForced) document.body.classList.add('mask-desktop');
    else document.body.classList.remove('mask-desktop');
  }, [theme, desktopForced]);

  // iOS 上软键盘不会缩小 layout viewport，只是缩小 visualViewport 并把页面往上顶。
  // 这里同时写入真实高度（--app-height）和偏移（--app-offset），键盘弹出时
  // 主动把页面滚回顶部，避免输入区被顶到键盘下面 —— 之前的表现就是
  // 「一点输入框，上面的消息全看不见了」。
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    let baseHeight = vv ? vv.height : window.innerHeight;
    const apply = () => {
      const h = vv ? vv.height : window.innerHeight;
      const top = vv ? vv.offsetTop : 0;
      if (h) root.style.setProperty('--app-height', `${Math.round(h)}px`);
      root.style.setProperty('--app-offset', `${Math.round(top)}px`);
      // 键盘弹出（高度骤减）时把页面拉回顶部，让「消息区 + 输入框」都留在可视范围内
      if (h && h < baseHeight - 120) window.scrollTo(0, 0);
      if (h && h > baseHeight) baseHeight = h; // 记录没有键盘时的基准高度
    };
    apply();
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    window.addEventListener('orientationchange', apply);
    window.addEventListener('resize', apply);
    return () => {
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      window.removeEventListener('orientationchange', apply);
      window.removeEventListener('resize', apply);
    };
  }, []);
  // 挂载时从服务端拉取主题，保证 PC 与移动端一致（服务端为权威来源）
  useEffect(() => {
    api.getProfile().then((p) => {
      if (p.theme === 'light' || p.theme === 'dark') {
        setTheme((cur) => (cur === p.theme ? cur : p.theme));
      }
    }).catch(() => {});
  }, []);
  const toggle = () => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      api.saveProfile({ theme: next }).catch(() => {});
      return next;
    });
  };

  return (
    <ThemeCtx.Provider value={{ theme, toggle }}>
      <ToastProvider>
        <div className="app-shell">
          {!isMobile && <Sidebar />}
          <main className="main-area">
            <Routes>
              <Route path="/" element={isMobile ? <ChatsPage /> : <EmptyChat />} />
              <Route path="/chat/:characterId" element={<Chat />} />
              <Route path="/characters" element={<Characters />} />
              <Route path="/editor" element={<EditorRoute />} />
              <Route path="/editor/:id" element={<EditorRoute />} />
              <Route path="/character/:id/memory" element={<Memory />} />
              <Route path="/character/:id/lore" element={<Lorebook />} />
              <Route path="/import" element={<Import />} />
              <Route path="/create" element={<CardAI />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
          </main>
          {isMobile && <MobileTabBar />}
        </div>
      </ToastProvider>
    </ThemeCtx.Provider>
  );
}
