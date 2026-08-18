import React, { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';
import CharacterMenu from './CharacterMenu.jsx';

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
          <img src="/icon.png?v=2" alt="Mask" className="brand-icon" />
          <div>Mask</div>
        </div>
        <div className="topbar-spacer" />
        <button className="btn btn-icon btn-ghost no-drag" title="新建角色" onClick={() => navigate('/editor')}><Icon name="plus" size={18} /></button>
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
