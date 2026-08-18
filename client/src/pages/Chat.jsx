import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useMediaQuery from '../hooks/useMediaQuery.js';
import useUserProfile from '../hooks/useUserProfile.js';
import { api, chatStream, imageUrl } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';
import ImageLightbox from '../components/ImageLightbox.jsx';
import VoiceBubble from '../components/VoiceBubble.jsx';
import CallScreen from '../components/CallScreen.jsx';
import ImageGallery from '../components/ImageGallery.jsx';
import useMediaRecorder from '../hooks/useMediaRecorder.js';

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

function safeMeta(m) {
  if (!m) return {};
  if (typeof m === 'object') return m;
  try { return JSON.parse(m); } catch { return {}; }
}

function formatTimeSep(ts) {
  const d = new Date(ts);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thatDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today - thatDay) / 86400000);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diffDays === 0) return hm;
  if (diffDays === 1) return `昨天 ${hm}`;
  if (diffDays < 7) return `星期${'日一二三四五六'[d.getDay()]} ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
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
  const [lightbox, setLightbox] = useState(null);
  const [inCall, setInCall] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genPrompt, setGenPrompt] = useState('');
  const [genNsfw, setGenNsfw] = useState(false);
  const [genLoading, setGenLoading] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const { profile } = useUserProfile();
  const recorder = useMediaRecorder();
  const bottomRef = useRef();
  const textRef = useRef();
  const fileInputRef = useRef();
  useEffect(() => { if (recorder.error) toast(recorder.error, 'err'); }, [recorder.error]);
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
    api.getMessages(id).then((list) => setMessages(list.map((m) => ({ ...m, meta: safeMeta(m.meta) })))).catch((e) => toast(e.message, 'err'));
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
      setMessages((ms) => [...ms, { id: 'u' + Date.now(), role: 'user', content: text, created_at: Date.now() }]);
      setInput('');
      streamChat(text);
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

  const streamChat = (text, regenerate = false, images = null, voice = null) => {
    setStreaming(true);
    setMessages((ms) => [...ms, { id: 'tmp', role: 'assistant', content: '', _ph: true }]);
    let acc = '';
    chatStream(
      { conversation_id: convId, character_id: characterId, message: text, regenerate, images, voice },
      {
        onConv: (id) => { setConvId(id); localStorage.setItem(`mask:lastConv:${characterId}`, id); },
        onToken: (t) => { acc += t; setMessages((ms) => ms.map((m) => (m.id === 'tmp' ? { ...m, content: acc } : m))); },
        onDone: (payload) => {
          const list = Array.isArray(payload) ? payload : (payload ? [payload] : []);
          setMessages((ms) => {
            const kept = ms.filter((m) => m.id !== 'tmp');
            list.forEach((msg, i) => kept.push({ ...msg, meta: safeMeta(msg.meta), _last: i === list.length - 1 }));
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

  // textarea 自动增高：scrollHeight 驱动，限制 1~5 行
  const autoGrow = (el) => {
    if (!el) return;
    el.style.height = 'auto';
    const lineH = 22;
    const min = lineH + 20; // 1 行
    const max = lineH * 5 + 20; // 5 行
    const h = Math.min(max, Math.max(min, el.scrollHeight));
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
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

  const sendImage = async (file) => {
    if (streaming) return;
    const tmpId = 'img' + Date.now();
    setMessages((ms) => [...ms, { id: tmpId, role: 'user', type: 'image', content: '[图片]', meta: { file: null, mime: file.type, caption: '' }, created_at: Date.now() }]);
    try {
      const up = await api.uploadImage(file);
      setMessages((ms) => ms.map((m) => m.id === tmpId ? { ...m, meta: { ...m.meta, file: up.file, mime: up.mime } } : m));
      streamChat('', false, [{ file: up.file, mime: up.mime }]);
    } catch (e) {
      toast(e.message, 'err');
      setMessages((ms) => ms.filter((m) => m.id !== tmpId));
    }
  };

  const onPickImage = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) sendImage(f);
  };

  const toggleVoice = async () => {
    if (streaming) return;
    if (recorder.recording) {
      try {
        const { blob, dur } = await recorder.stop();
        await sendVoiceBlob(blob, dur);
      } catch (e) { toast(e.message, 'err'); }
    } else {
      recorder.start();
    }
  };

  const sendVoiceBlob = async (blob, dur) => {
    const tmpId = 'voice' + Date.now();
    setMessages((ms) => [...ms, { id: tmpId, role: 'user', type: 'voice', content: '', meta: { file: null, mime: blob.type, dur }, created_at: Date.now() }]);
    try {
      const up = await api.uploadAudio(blob);
      setMessages((ms) => ms.map((m) => m.id === tmpId ? { ...m, content: up.text || '[语音]', meta: { ...m.meta, file: up.file } } : m));
      streamChat(up.text || '', false, null, { file: up.file, mime: up.mime || blob.type, dur });
    } catch (e) {
      toast(e.message, 'err');
      setMessages((ms) => ms.filter((m) => m.id !== tmpId));
    }
  };

  const doGenerate = async () => {
    if (genLoading) return;
    setGenLoading(true);
    try {
      const r = await api.generateImage(characterId, convId, genPrompt.trim() || null, genNsfw);
      setMessages((ms) => [...ms, { ...r.message, meta: safeMeta(r.message.meta), _last: true }]);
      setGenPrompt('');
      setGenOpen(false);
      toast('图片已生成');
    } catch (e) { toast(e.message, 'err'); } finally { setGenLoading(false); }
  };

  const copyMessage = (text) => {
    navigator.clipboard?.writeText(text).then(() => toast('已复制')).catch(() => toast('复制失败', 'err'));
  };

  const deleteMessage = (id) => {
    if (!confirm('删除这条消息？')) return;
    if (!convId) { setMessages((ms) => ms.filter((m) => m.id !== id)); return; }
    api.deleteMessage(convId, id)
      .then(() => setMessages((ms) => ms.filter((m) => m.id !== id)))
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
        <button className="btn btn-icon btn-ghost" title="语音通话" onClick={() => setInCall(true)}><Icon name="phone" size={20} /></button>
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
        {messages.map((m, i) => {
          const meta = safeMeta(m.meta);
          const isImage = m.type === 'image';
          const prev = messages[i - 1];
          const showSep = m.created_at && (!prev || m.created_at - prev.created_at > 5 * 60 * 1000);
          return (
            <React.Fragment key={m.id}>
              {showSep && <div className="time-sep">{formatTimeSep(m.created_at)}</div>}
              <div className={`msg-row ${m.role === 'user' ? 'user' : 'bot'}`}>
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
                  <div className={`bubble ${m.role === 'user' ? 'user' : 'bot'}${isImage ? ' bubble-image' : ''}${m.type === 'voice' ? ' bubble-voice' : ''}`}>
                    {isImage ? (
                      <>
                        {meta.file ? (
                          <img className="bubble-img" src={imageUrl(meta.file)} onClick={() => setLightbox(imageUrl(meta.file))} alt={meta.caption || '图片'} />
                        ) : (
                          <div className="bubble-img-loading">图片上传中…</div>
                        )}
                        {meta.caption && <div className="bubble-img-caption">{meta.caption}</div>}
                      </>
                    ) : m.type === 'voice' ? (
                      <VoiceBubble meta={meta} text={m.content} />
                    ) : (
                      m.content || (m._ph ? <span className="typing"><span /><span /><span /></span> : '')
                    )}
                  </div>
                  {!m._ph && (
                    <div className="msg-actions" style={{ justifyContent: m.role === 'user' ? 'flex-start' : 'flex-end' }}>
                      {!isImage && m.type !== 'voice' && m.content && (
                        <button className="btn btn-icon btn-ghost btn-sm" title="复制" onClick={() => copyMessage(m.content)}><Icon name="copy" size={14} /></button>
                      )}
                      {m.role === 'assistant' && (
                        <button className="btn btn-icon btn-ghost btn-sm" title="重新生成" disabled={streaming} onClick={() => send(true)}><Icon name="refresh" size={14} /></button>
                      )}
                      <button className="btn btn-icon btn-ghost btn-sm" title="删除" onClick={() => deleteMessage(m.id)}><Icon name="trash" size={14} /></button>
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="composer">
        <button className="composer-btn" onClick={() => fileInputRef.current?.click()} disabled={streaming} aria-label="发送图片"><Icon name="image" size={22} /></button>
        <textarea ref={textRef} rows={1} value={input} title="输入 @记住：xxx 可让角色记住" placeholder={recorder.recording ? '录音中，再次点击麦克风结束发送…' : '说点什么…'} onChange={(e) => { setInput(e.target.value); autoGrow(e.target); }} onKeyDown={onKey} />
        <button className={`composer-btn${recorder.recording ? ' recording' : ''}`} onClick={toggleVoice} disabled={streaming} aria-label="语音"><Icon name="mic" size={22} /></button>
        <button className="send-btn" onClick={() => send()} disabled={streaming || !input.trim()} aria-label="发送"><Icon name="send" size={20} /></button>
        <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={onPickImage} />
      </div>

      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}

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
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { setGenOpen(true); setMenuOpen(false); }}>
              <Icon name="image" size={18} /> 生成图片
            </button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { setGalleryOpen(true); setMenuOpen(false); }}>
              <Icon name="image" size={18} /> 生成记录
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

      {genOpen && (
        <Modal title="生成图片" onClose={() => setGenOpen(false)}>
          <div className="field">
            <label>图片描述（可留空，将根据人设与对话自动生成）</label>
            <textarea className="textarea" value={genPrompt} onChange={(e) => setGenPrompt(e.target.value)} placeholder="例如：她在月光下的海边回头微笑…" />
          </div>
          {character.nsfw && !character.minor && (
            <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <input id="genNsfw" type="checkbox" checked={genNsfw} onChange={(e) => setGenNsfw(e.target.checked)} />
              <label htmlFor="genNsfw" style={{ marginBottom: 0 }}>NSFW 内容</label>
            </div>
          )}
          <button className="btn btn-primary" onClick={doGenerate} disabled={genLoading}>{genLoading ? '生成中…' : '生成'}</button>
        </Modal>
      )}

      {galleryOpen && <ImageGallery characterId={characterId} onClose={() => setGalleryOpen(false)} />}

      {inCall && <CallScreen character={character} onClose={() => setInCall(false)} />}
    </div>
  );
}
