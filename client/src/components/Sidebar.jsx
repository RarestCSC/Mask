import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';
import CharacterMenu from './CharacterMenu.jsx';

function MaskBrandLockup() {
  return (
    <svg width="147.5" height="40" viewBox="0 0 147.5 40" fill="none" xmlns="http://www.w3.org/2000/svg"
         className="brand-lockup" role="img" aria-label="Mask">
      <g transform="translate(3 0.08) scale(1.72966)">
        <path d="M5.743 4C1.703 4 .306 13.31.002 15.83c-.026.216.241.328.404.182 7.957-7.15 11.644 3.594 14.802 3.594-1.768 0-3.063-4.94-4.69-9.263C9.253 6.985 7.788 4 5.743 4z" fill="url(#mask-brand-g0)" />
        <path d="M23.58 15.76c.153.185.454.063.417-.174-.364-2.303-1.562-8.395-4.078-8.395-1.547 0-1.941 3.084-2.337 6.178l-.002.01c3.381 0 4.665.758 6 2.38z" fill="url(#mask-brand-g1)" />
        <path d="M10.517 10.343c1.627 4.322 2.923 9.263 4.69 9.263 1.573 0 1.975-3.117 2.373-6.226l.002-.01c.396-3.095.79-6.18 2.336-6.18-3.1 0-4.71 11.248-9.4 3.153z" fill="#DDB1FF" />
        <defs>
          <linearGradient id="mask-brand-g0" x1="0" x2="15.209" y1="11.563" y2="12.019" gradientUnits="userSpaceOnUse">
            <stop stopColor="#3239DC" /><stop offset="1" stopColor="#5A38E2" />
          </linearGradient>
          <linearGradient id="mask-brand-g1" x1="17.58" x2="24.003" y1="11.387" y2="11.533" gradientUnits="userSpaceOnUse">
            <stop stopColor="#3239DC" /><stop offset="1" stopColor="#5A38E2" />
          </linearGradient>
        </defs>
      </g>
      <g fill="none" stroke="var(--ink)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"
         transform="translate(60.51 7.5)">
        <path d="M 2.5 23.5 L 2.5 2.5 L 11 17 L 19.5 2.5 L 19.5 23.5" />
        <g transform="translate(26.5 0)">
          <path d="M 16.5 23.5 L 16.5 12.2 C 16.5 10.5 15.3 9.6 13.7 9.8 M 2.5 16.5 A 7 7 0 1 0 16.5 16.5 A 7 7 0 1 0 2.5 16.5" />
        </g>
        <g transform="translate(48.5 0)">
          <path d="M 11.7 11.4 C 10.9 9.7 8.7 9.1 6.9 9.7 C 4.7 10.4 4.1 12.8 6.1 14.2 C 7.3 15.0 9.1 15.3 10.3 16.2 C 12.5 17.6 12.3 20.6 10.1 21.9 C 8.3 23.0 5.3 22.6 4 21" />
        </g>
        <g transform="translate(67.5 0)">
          <path d="M 2.5 23.5 L 2.5 2.5 M 2.5 15.5 L 10.5 9.5 M 6.5 12.5 L 13.5 23.5" />
        </g>
      </g>
    </svg>
  );
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}/${d.getDate()}`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function formatPreview(c) {
  if (c.last_message) return c.last_message;
  if (c.first_mes) return c.first_mes;
  if (c.personality) return c.personality;
  return '开始聊天…';
}

export default function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [chars, setChars] = useState([]);
  const [q, setQ] = useState('');
  const [menuChar, setMenuChar] = useState(null);

  useEffect(() => { api.listCharacters().then(setChars).catch((e) => toast(e.message, 'err')); }, []);

  const activeId = useMemo(() => {
    const m = location.pathname.match(/^\/chat\/([^/]+)/);
    return m ? m[1] : null;
  }, [location.pathname]);

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return chars;
    return chars.filter((c) => (c.name + ' ' + (c.description || '') + ' ' + (c.tags || []).join(' ')).toLowerCase().includes(k));
  }, [chars, q]);

  return (
    <aside className="sidebar">
      <div className="topbar sidebar-topbar">
        <div className="brand">
          <MaskBrandLockup />
        </div>
        <div className="topbar-spacer" />
        <button className="btn btn-icon btn-ghost no-drag" title="新建角色" onClick={() => navigate('/editor')}><Icon name="plus" size={18} /></button>
        <button className="btn btn-icon btn-ghost no-drag" title="AI 创建角色" onClick={() => navigate('/create')}><Icon name="spark" size={18} /></button>
        <button className="btn btn-icon btn-ghost no-drag" title="导入" onClick={() => navigate('/import')}><Icon name="import" size={18} /></button>
        <button className="btn btn-icon btn-ghost no-drag" title="设置" onClick={() => navigate('/settings')}><Icon name="settings" size={18} /></button>
      </div>

      <div className="search-box">
        <span className="search-icon"><Icon name="search" size={16} /></span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索角色…" />
      </div>

      <div className="chat-list">
        {filtered.length === 0 && chars.length > 0 && (
          <div className="empty"><div className="empty-icon">🔍</div><div>未找到角色</div></div>
        )}
        {filtered.map((c) => (
          <div key={c.id} className={`chat-item ${activeId === c.id ? 'active' : ''}`} onClick={() => navigate(`/chat/${c.id}`)}>
            <Avatar avatar={c.avatar} name={c.name} size={48} className="chat-item-avatar" />
            <div className="chat-item-body">
              <div className="chat-item-top">
                <div className="chat-item-name">{c.name}</div>
                <div className="chat-item-time">{formatTime(c.last_message_at || c.updated_at)}</div>
              </div>
              <div className="chat-item-preview">{formatPreview(c)}</div>
            </div>
            <button
              className="btn btn-icon btn-ghost no-drag"
              style={{ opacity: 0.7, marginLeft: 4 }}
              onClick={(e) => { e.stopPropagation(); setMenuChar(c); }}
              title="更多"
              aria-label="角色菜单"
            >
              <Icon name="more" size={18} />
            </button>
          </div>
        ))}
      </div>

      {menuChar && (
        <CharacterMenu
          character={menuChar}
          onClose={() => setMenuChar(null)}
          onDeleted={(c) => {
            setChars((cs) => cs.filter((x) => x.id !== c.id));
            if (activeId === c.id) navigate('/');
          }}
        />
      )}
    </aside>
  );
}
