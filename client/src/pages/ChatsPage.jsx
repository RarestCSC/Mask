import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import CharacterMenu from '../components/CharacterMenu.jsx';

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

export default function ChatsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [chars, setChars] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [menuChar, setMenuChar] = useState(null);

  const load = () => {
    setLoading(true);
    api.listCharacters()
      .then(setChars)
      .catch((e) => toast(e.message, 'err'))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return chars;
    return chars.filter((c) => (c.name + ' ' + (c.description || '') + ' ' + (c.tags || []).join(' ')).toLowerCase().includes(k));
  }, [chars, q]);

  return (
    <div className="chat-shell mobile-chats">
      <div className="topbar wechat-topbar">
        <div className="topbar-title">消息</div>
        <div className="topbar-spacer" />
        <button className="btn btn-icon btn-ghost" onClick={() => navigate('/import')} title="粘贴或导入角色卡" aria-label="粘贴或导入角色卡"><Icon name="import" size={20} /></button>
        <button className="btn btn-icon btn-ghost" onClick={() => navigate('/editor')}><Icon name="plus" size={22} /></button>
      </div>

      <div className="search-box wechat-search">
        <span className="search-icon"><Icon name="search" size={16} /></span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索" />
      </div>

      <div className="chat-list">
        {loading ? (
          <div className="empty"><div className="section-sub">加载中…</div></div>
        ) : filtered.length === 0 ? (
          <div className="empty">
            <div className="empty-icon">💬</div>
            <div>还没有对话</div>
          </div>
        ) : (
          filtered.map((c) => (
            <div key={c.id} className="chat-item wechat-item" onClick={() => navigate(`/chat/${c.id}`)}>
              <Avatar avatar={c.avatar} name={c.name} size={50} className="chat-item-avatar" />
              <div className="chat-item-body">
                <div className="chat-item-top">
                  <div className="chat-item-name">{c.name}</div>
                  <div className="chat-item-time">{formatTime(c.last_message_at || c.updated_at)}</div>
                </div>
                <div className="chat-item-preview">{formatPreview(c)}</div>
              </div>
              <button
                className="btn btn-icon btn-ghost"
                style={{ opacity: 0.7, marginLeft: 4 }}
                onClick={(e) => { e.stopPropagation(); setMenuChar(c); }}
                title="更多"
                aria-label="角色菜单"
              >
                <Icon name="more" size={18} />
              </button>
            </div>
          ))
        )}
      </div>

      {menuChar && (
        <CharacterMenu
          character={menuChar}
          onClose={() => setMenuChar(null)}
          onDeleted={(c) => setChars((cs) => cs.filter((x) => x.id !== c.id))}
        />
      )}
    </div>
  );
}
