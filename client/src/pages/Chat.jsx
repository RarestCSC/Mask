import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useMediaQuery from '../hooks/useMediaQuery.js';
import useUserProfile from '../hooks/useUserProfile.js';
import { api, chatStream } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';

// 移动端左边缘右滑返回手势
function useSwipeBack(onBack) {
  const start = useRef(null);
  useEffect(() => {
    const onTouchStart = (e) => {
      const x = e.touches[0].clientX;
      if (x < 28) start.current = { x, y: e.touches[0].clientY, t: Date.now() };
    };
    const onTouchMove = (e) => {
      if (!start.current) return;
      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      const dx = x - start.current.x;
      const dy = Math.abs(y - start.current.y);
      // 水平滑动足够且未大幅上下滑动
      if (dx > 70 && dy < 50) {
        e.preventDefault();
      }
    };
    const onTouchEnd = (e) => {
      if (!start.current) return;
      const x = e.changedTouches[0].clientX;
      const y = e.changedTouches[0].clientY;
      const dx = x - start.current.x;
      const dy = Math.abs(y - start.current.y);
      const dt = Date.now() - start.current.t;
      if (dx > 70 && dy < 50 && dt < 400) onBack();
      start.current = null;
    };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: false });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [onBack]);
}

export default function Chat() {
  const { characterId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const isMobile = useMediaQuery('(max-width: 767px)');

  const [character, setCharacter] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [convId, setConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [allChars, setAllChars] = useState([]);
  const { profile } = useUserProfile();
  const bottomRef = useRef();
  const textRef = useRef();
  useSwipeBack(() => navigate('/'));

  const loadChar = () => api.getCharacter(characterId).then(setCharacter).catch((e) => toast(e.message, 'err'));
  const loadConvs = () => api.listConversations(characterId).then(setConversations).catch(() => {});

  useEffect(() => {
    loadChar();
    api.listConversations(characterId).then((list) => {
      setConversations(list);
      const lastKey = `mask:lastConv:${characterId}`;
      const lastId = localStorage.getItem(lastKey);
      const pick = lastId && list.find((c) => c.id === lastId) ? lastId : (list[0]?.id || null);
      openConv(pick);
    }).catch(() => {});
    api.listCharacters().then(setAllChars);
  }, [characterId]);

  const openConv = (id) => {
    setConvId(id);
    const lastKey = `mask:lastConv:${characterId}`;
    if (!id) { setMessages([]); localStorage.removeItem(lastKey); return; }
    localStorage.setItem(lastKey, id);
    api.getMessages(id).then(setMessages).catch((e) => toast(e.message, 'err'));
  };

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, streaming]);

  const send = (regenerate = false) => {
    if (streaming) return;
    if (!regenerate) {
      const text = input.trim();
      if (!text) return;
      const m = text.match(/^@记住[:：]\s*(.+)$/);
      if (m) {
        api.addMemory(characterId, { type: 'manual', content: m[1].trim(), keywords: [] })
          .then(() => toast('已记住：' + m[1].trim())).catch((e) => toast(e.message, 'err'));
        setInput(''); return;
      }
      setMessages((ms) => [...ms, { id: 'u' + Date.now(), role: 'user', content: text }]);
      setInput('');
      streamChat(text, null);
    } else {
      const lastUser = [...messages].reverse().find((m) => m.role === 'user');
      setMessages((ms) => {
        const copy = [...ms];
        if (copy.length && copy[copy.length - 1].role === 'assistant') copy.pop();
        return copy;
      });
      streamChat(lastUser?.content || '', true);
    }
  };

  const streamChat = (text, regenerate) => {
    setStreaming(true);
    setMessages((ms) => [...ms, { id: 'tmp', role: 'assistant', content: '', _ph: true }]);
    let acc = '';
    chatStream(
      { conversation_id: convId, character_id: characterId, message: text, regenerate },
      {
        onConv: (id) => { setConvId(id); localStorage.setItem(`mask:lastConv:${characterId}`, id); },
        onToken: (t) => { acc += t; setMessages((ms) => ms.map((m) => (m.id === 'tmp' ? { ...m, content: acc } : m))); },
        onDone: (payload) => {
          const list = Array.isArray(payload) ? payload : (payload ? [payload] : []);
          setMessages((ms) => {
            const kept = ms.filter((m) => m.id !== 'tmp');
            list.forEach((msg, i) => kept.push({ ...msg, _last: i === list.length - 1 }));
            return kept;
          });
          setStreaming(false);
          loadConvs();
        },
        onMemory: (cnt) => { if (cnt) toast(`已自动记住 ${cnt} 条新记忆`); },
        onError: (err) => { toast(err, 'err'); setMessages((ms) => ms.filter((m) => m.id !== 'tmp')); setStreaming(false); },
      }
    );
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const clearChatHistory = () => {
    if (!confirm('确定清空该角色的全部聊天记录吗？此操作不可恢复。')) return;
    api.clearConversations(characterId)
      .then(() => {
        setConvId(null);
        setMessages([]);
        setConversations([]);
        localStorage.removeItem(`mask:lastConv:${characterId}`);
        setMenuOpen(false);
        toast('已清除聊天记录');
      })
      .catch((e) => toast(e.message, 'err'));
  };

  if (!character) return <div className="empty"><div>加载中…</div></div>;

  return (
    <div className="chat-shell">
      <div className="chat-head">
        {isMobile && <button className="btn btn-icon btn-ghost" onClick={() => navigate('/')} aria-label="返回"><Icon name="back" size={22} /></button>}
        <button className="avatar-tap" title="编辑角色" onClick={() => navigate(`/editor/${characterId}`)}>
          <Avatar avatar={character.avatar} name={character.name} size={40} />
        </button>
        <div className="chat-head-info">
          <div className="chat-head-name">{character.name}</div>
        </div>
        {!isMobile && (
          <>
            <button className="btn btn-icon btn-ghost" title="返回" onClick={() => navigate('/')}><Icon name="back" size={18} /></button>
            <button className="btn btn-icon btn-ghost" title="刷新" onClick={() => window.location.reload()}><Icon name="refresh" size={18} /></button>
          </>
        )}
        <button className="btn btn-icon btn-ghost" title="更多" onClick={() => setMenuOpen(true)}><Icon name="more" size={20} /></button>
      </div>

      <div className="chat-body">
        {messages.length === 0 && (
          <div className="msg-row bot">
            <button className="avatar-tap" title="编辑角色" onClick={() => navigate(`/editor/${characterId}`)}>
              <Avatar avatar={character.avatar} name={character.name} size={36} />
            </button>
            <div className="bubble bot">{character.first_mes || `你好，我是${character.name}。有什么想聊的？`}</div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg-row ${m.role === 'user' ? 'user' : 'bot'}`}>
            <button
              className="avatar-tap"
              title={m.role === 'user' ? '编辑我的资料' : '编辑角色'}
              onClick={() => navigate(m.role === 'user' ? '/settings' : `/editor/${characterId}`)}
            >
              <Avatar
                avatar={m.role === 'user' ? profile.avatar : character.avatar}
                name={m.role === 'user' ? profile.nickname : character.name}
                size={36}
                className={m.role === 'user' ? 'msg-user-avatar' : ''}
              />
            </button>
            <div className="msg-bubble-wrap">
              <div className={`bubble ${m.role === 'user' ? 'user' : 'bot'}`}>
                {m.content || (m._ph ? <span className="typing"><span /><span /><span /></span> : '')}
              </div>
              {m.role === 'assistant' && !m._ph && (
                <div className="msg-actions" style={{ justifyContent: 'flex-end' }}>
                  <button className="btn btn-icon btn-ghost btn-sm" title="重新生成" disabled={streaming} onClick={() => send(true)}><Icon name="refresh" size={14} /></button>
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="composer">
        <textarea ref={textRef} rows={1} value={input} placeholder='说点什么…（输入 @记住：xxx 可让角色记住）' onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} />
        <button className="send-btn" onClick={() => send()} disabled={streaming || !input.trim()} aria-label="发送"><Icon name="send" size={20} /></button>
      </div>

      {switchOpen && (
        <Modal title="切换角色" onClose={() => setSwitchOpen(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(130px,1fr))', gap: 10 }}>
            {allChars.map((c) => (
              <button key={c.id} className="char-card" onClick={() => { setSwitchOpen(false); navigate(`/chat/${c.id}`); }}>
                <Avatar avatar={c.avatar} name={c.name} size={44} />
                <div className="char-card-name">{c.name}</div>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {menuOpen && (
        <Modal title="更多" onClose={() => setMenuOpen(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {isMobile && (
              <div className="field" style={{ marginBottom: 0 }}>
                <label>切换对话</label>
                <select className="select" value={convId || ''} onChange={(e) => { openConv(e.target.value || null); setMenuOpen(false); }}>
                  <option value="">＋ 新对话</option>
                  {conversations.map((c, i) => <option key={c.id} value={c.id}>{c.title || `对话 ${conversations.length - i}`}</option>)}
                </select>
              </div>
            )}
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { setSwitchOpen(true); setMenuOpen(false); }}>
              <Icon name="spark" size={18} /> 切换角色
            </button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { navigate(`/character/${characterId}/memory`); setMenuOpen(false); }}>
              <Icon name="memory" size={18} /> 记忆
            </button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { navigate(`/character/${characterId}/lore`); setMenuOpen(false); }}>
              <Icon name="book" size={18} /> 世界书
            </button>
            <button className="btn btn-danger" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={clearChatHistory}>
              <Icon name="trash" size={18} /> 清除聊天记录
            </button>
            {isMobile && (
              <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { window.location.reload(); setMenuOpen(false); }}>
                <Icon name="refresh" size={18} /> 刷新
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
