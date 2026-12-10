import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import useMediaQuery from '../hooks/useMediaQuery.js';
import useUserProfile from '../hooks/useUserProfile.js';
import { api, chatStream, imageUrl, backgroundUrl, expressionUrl } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';
import ImageLightbox from '../components/ImageLightbox.jsx';
import VoiceBubble from '../components/VoiceBubble.jsx';
import CallScreen from '../components/CallScreen.jsx';
import ImageGallery from '../components/ImageGallery.jsx';
import useMediaRecorder from '../hooks/useMediaRecorder.js';
import RichMessage from '../components/RichMessage.jsx';
import ImmersiveProfile from '../components/ImmersiveProfile.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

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

// 卡片宏：{{char}} / {{user}}（也兼容 <CHAR> <USER>）
// 服务端会在落库前展开；这里兜住「还没建会话时」直接展示 first_mes 的情况。
function macroText(text, { charName = '', userName = '你' } = {}) {
  if (!text || typeof text !== 'string') return text;
  return text
    .replace(/\{\{char\}\}|\{\{Char\}\}|<char>|<CHAR>/g, charName || '角色')
    .replace(/\{\{user\}\}|\{\{User\}\}|<user>|<USER>/g, userName || '你');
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
  const [sessionOpen, setSessionOpen] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [allChars, setAllChars] = useState([]);
  const [lightbox, setLightbox] = useState(null);
  const [inCall, setInCall] = useState(false);
  const [genOpen, setGenOpen] = useState(false);
  const [genPrompt, setGenPrompt] = useState('');
  const [genNsfw, setGenNsfw] = useState(false);
  const [genSize, setGenSize] = useState('1024x1024');
  const [genLoading, setGenLoading] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);   // { id, content }
  const [greetingOpen, setGreetingOpen] = useState(false);
  const [greetings, setGreetings] = useState([]);
  const [speaking, setSpeaking] = useState(null);
  const { profile } = useUserProfile();
  const recorder = useMediaRecorder();
  const bottomRef = useRef();
  const textRef = useRef();
  const fileInputRef = useRef();
  const abortRef = useRef(null);
  const audioRef = useRef(null);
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

  // 滚动跟随：流式时用瞬时滚动（smooth 会被每个 token 打断，看起来在抖），
  // 且只在「本来就在底部附近」时跟随，避免用户往上翻历史时被拽回来。
  useEffect(() => {
    const el = bottomRef.current;
    if (!el) return;
    const container = el.parentElement;
    const distance = container ? container.scrollHeight - container.scrollTop - container.clientHeight : 0;
    if (streaming || distance < 240) {
      el.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth', block: 'end' });
    }
  }, [messages, streaming]);

  // 键盘弹出/收起（visualViewport 变化）后把最新消息拉回视野，
  // 否则 iOS 上输入框一聚焦，上面的消息就被顶出屏幕。
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setTimeout(() => bottomRef.current?.scrollIntoView({ block: 'end' }), 120);
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

  const send = (regenerate = false, opts = {}) => {
    if (streaming) return;
    if (opts.regenerateFrom) { streamChat('', { regenerateFrom: opts.regenerateFrom }); return; }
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
      if (textRef.current) { textRef.current.style.height = 'auto'; }
      streamChat(text);
    } else {
      streamChat('', { regenerate: true });
    }
  };

  const stopStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const streamChat = (text, opts = {}) => {
    const { regenerate = false, regenerateFrom = null, images = null, voice = null, greetingIdx } = opts;
    setStreaming(true);
    setNotice('');
    setMessages((ms) => [...ms, { id: 'tmp', role: 'assistant', content: '', _ph: true }]);
    let acc = '';
    let activeConvId = convId;
    const controller = new AbortController();
    abortRef.current = controller;
    const refreshMessages = () => {
      if (!activeConvId) return;
      api.getMessages(activeConvId).then((items) => {
        setMessages(items.map((m) => ({ ...m, meta: safeMeta(m.meta) })));
      }).catch(() => {});
    };
    chatStream(
      { conversation_id: convId, character_id: characterId, message: text, regenerate, regenerateFrom, images, voice, greetingIdx, signal: controller.signal },
      {
        onConv: (id) => {
          activeConvId = id;
          setConvId(id);
          localStorage.setItem(`mask:lastConv:${characterId}`, id);
        },
        onReset: () => { acc = ''; setMessages((ms) => ms.map((m) => (m.id === 'tmp' ? { ...m, content: '', _ph: true } : m))); },
        onNotice: (msg) => setNotice(msg),
        onToken: (t) => {
          acc += t;
          setMessages((ms) => ms.map((m) => (m.id === 'tmp' ? { ...m, content: acc, _ph: false } : m)));
        },
        onDone: (payload) => {
          const list = Array.isArray(payload) ? payload : (payload ? [payload] : []);
          setMessages((ms) => {
            const kept = ms.filter((m) => m.id !== 'tmp');
            list.forEach((msg) => kept.push({ ...msg, meta: safeMeta(msg.meta) }));
            return kept;
          });
          setStreaming(false);
          setNotice('');
          abortRef.current = null;
          loadConvs();
          refreshMessages();
        },
        onMemory: (cnt) => { if (cnt) toast(`已自动记住 ${cnt} 条新记忆`); },
        onError: (err) => {
          toast(err, 'err');
          // 把用户刚输入的内容放回输入框，别让人重打一遍
          if (text && !regenerate && !regenerateFrom) setInput((cur) => (cur ? cur : text));
          setMessages((ms) => ms.filter((m) => m.id !== 'tmp'));
          setStreaming(false);
          setNotice('');
          abortRef.current = null;
          refreshMessages();
        },
      }
    ).catch((e) => {
      if (e?.name === 'AbortError') return;
      toast(e.message, 'err');
      setMessages((ms) => ms.filter((m) => m.id !== 'tmp'));
      setStreaming(false);
      setNotice('');
      abortRef.current = null;
      refreshMessages();
    });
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
    setConfirmState({
      title: '清除聊天记录',
      message: '确定清空该角色的全部聊天记录吗？此操作不可恢复。',
      confirmText: '清除记录',
      danger: true,
      onConfirm: () => {
        setConfirmState(null);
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
      },
    });
  };

  const sendImage = async (file) => {
    if (streaming) return;
    const tmpId = 'img' + Date.now();
    setMessages((ms) => [...ms, { id: tmpId, role: 'user', type: 'image', content: '[图片]', meta: { file: null, mime: file.type, caption: '' }, created_at: Date.now() }]);
    try {
      const up = await api.uploadImage(file);
      setMessages((ms) => ms.map((m) => m.id === tmpId ? { ...m, meta: { ...m.meta, file: up.file, mime: up.mime } } : m));
      streamChat('', { images: [{ file: up.file, mime: up.mime }] });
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
      streamChat(up.text || '', { voice: { file: up.file, mime: up.mime || blob.type, dur } });
    } catch (e) {
      toast(e.message, 'err');
      setMessages((ms) => ms.filter((m) => m.id !== tmpId));
    }
  };

  const doGenerate = async () => {
    if (genLoading) return;
    setGenLoading(true);
    try {
      const r = await api.generateImage(characterId, convId, genPrompt.trim() || null, genNsfw, genSize);
      if (r.conversation_id && r.conversation_id !== convId) {
        setConvId(r.conversation_id);
        localStorage.setItem(`mask:lastConv:${characterId}`, r.conversation_id);
        loadConvs();
      }
      setMessages((ms) => [...ms, { ...r.message, meta: safeMeta(r.message.meta) }]);
      setGenPrompt('');
      setGenOpen(false);
      toast('图片已生成');
    } catch (e) { toast(e.message, 'err'); } finally { setGenLoading(false); }
  };

  // 朗读某条回复：后端 /api/voice/tts 一直存在，但前端从未接过
  const speak = async (m) => {
    if (speaking === m.id) { audioRef.current?.pause(); audioRef.current = null; setSpeaking(null); return; }
    try {
      const r = await api.tts(m.content, characterId);
      audioRef.current?.pause();
      const audio = new Audio(r.url);
      audioRef.current = audio;
      setSpeaking(m.id);
      audio.onended = () => setSpeaking(null);
      audio.onerror = () => setSpeaking(null);
      audio.play();
    } catch (e) { toast(e.message, 'err'); setSpeaking(null); }
  };

  const startEdit = (m) => setEditing({ id: m.id, content: m.content || '' });

  // swipe：同一父节点下有多条候选回复时左右切换（旧版本不再被删除）
  const browseSibling = async (m, dir) => {
    if (!convId) return;
    try {
      const list = await api.siblings(convId, m.id);
      const idx = list.findIndex((s) => s.id === m.id);
      const next = list[idx + dir];
      if (!next) return;
      await api.activateMessage(convId, next.id);
      const items = await api.getMessages(convId);
      setMessages(items.map((x) => ({ ...x, meta: safeMeta(x.meta) })));
    } catch (e) { toast(e.message, 'err'); }
  };

  const saveEdit = async (m) => {
    const content = (editing?.content || '').trim();
    if (!content) return;
    try {
      await api.editMessage(convId, m.id, content);
      setMessages((ms) => ms.map((x) => (x.id === m.id ? { ...x, content } : x)));
      setEditing(null);
      if (m.role === 'user') {
        // 改完用户消息 → 从这条重新生成（后面的回复全部作废）
        send(false, { regenerateFrom: m.id });
      }
    } catch (e) { toast(e.message, 'err'); }
  };

  const openNewConversation = async () => {
    try {
      const list = await api.greetings(characterId);
      if (list.length <= 1) { openConv(null); return; }
      setGreetings(list);
      setGreetingOpen(true);
    } catch { openConv(null); }
  };

  const startWithGreeting = (idx) => {
    setGreetingOpen(false);
    setConvId(null);
    setMessages([]);
    streamChat('', { greetingIdx: idx });
  };

  const copyMessage = (text) => {
    navigator.clipboard?.writeText(text).then(() => toast('已复制')).catch(() => toast('复制失败', 'err'));
  };

  const deleteMessage = (id) => {
    setConfirmState({
      title: '删除消息',
      message: '删除这条消息？',
      confirmText: '删除',
      danger: true,
      onConfirm: () => {
        setConfirmState(null);
        if (!convId) { setMessages((ms) => ms.filter((m) => m.id !== id)); return; }
        api.deleteMessage(convId, id)
          .then(() => setMessages((ms) => ms.filter((m) => m.id !== id)))
          .catch((e) => toast(e.message, 'err'));
      },
    });
  };

  if (!character) return <div className="empty"><div>加载中…</div></div>;

  const latestExpression = [...messages].reverse().filter((m) => m.role === 'assistant')
    .map((m) => m.content?.match(/\[expression=([a-z0-9_-]+)\]/i)?.[1]?.toLowerCase())
    .find((name) => name && character.expression_images?.[name]);
  const sprite = latestExpression && character.expression_images?.[latestExpression];
  const immersive = character.chat_mode === 'immersive';

  return (
    <div className={`chat-shell chat-mode-${character.chat_mode || 'bubble'}${immersive ? ' immersive-shell' : ''}`} style={character.background ? { '--chat-bg-image': `url("${backgroundUrl(character.background)}")` } : undefined}>
      {immersive && !isMobile && <ImmersiveProfile character={character} profile={profile} onClose={() => navigate('/characters')} onEdit={() => navigate(`/editor/${characterId}`)} />}
      <div className="chat-main-pane">
      <div className="chat-head">
        {isMobile && <button className="btn btn-icon btn-ghost" onClick={() => navigate('/')} aria-label="返回"><Icon name="back" size={22} /></button>}
        {!immersive && <button className="avatar-tap" title="编辑角色" onClick={() => navigate(`/editor/${characterId}`)}>
          <Avatar avatar={character.avatar} name={character.name} size={40} />
        </button>}
        <div className="chat-head-info">
          <div className="chat-head-name">{character.name}</div>
        </div>
        {!isMobile && !immersive && (
          <>
            <button className="btn btn-icon btn-ghost" title="返回" onClick={() => navigate('/')}><Icon name="back" size={18} /></button>
            <button className="btn btn-icon btn-ghost" title="刷新" onClick={() => window.location.reload()}><Icon name="refresh" size={18} /></button>
          </>
        )}
        <button className={`btn btn-ghost ${immersive ? 'immersive-head-action' : 'btn-icon'}`} title="语音通话" aria-label="语音通话" onClick={() => setInCall(true)}><Icon name="phone" size={20} />{immersive && <span>语音通话</span>}</button>
        {immersive && <button className="btn btn-ghost immersive-head-action" title="角色资料" aria-label="角色资料" onClick={() => isMobile ? setProfileOpen(true) : navigate(`/editor/${characterId}`)}><Icon name="book" size={20} /><span>{isMobile ? '资料' : '角色设定'}</span></button>}
        <button className={`btn btn-ghost ${immersive ? 'immersive-head-action' : 'btn-icon'}`} title="更多" aria-label="更多" onClick={() => setMenuOpen(true)}><Icon name="more" size={20} />{immersive && <span>更多</span>}</button>
      </div>

      <div className="chat-body">
        {sprite && character.chat_mode !== 'bubble' && <img className="chat-expression-sprite" src={expressionUrl(sprite)} alt={`${character.name}：${latestExpression}`} />}
        {immersive && (character.scenario || character.description) && <section className="immersive-story-intro" aria-label="剧情简介">
          <span className="immersive-story-label">剧情简介</span>
          <p>{character.scenario || character.description}</p>
        </section>}
        {messages.length === 0 && (
          <div className="msg-row bot">
            <button className="avatar-tap" title="编辑角色" onClick={() => navigate(`/editor/${characterId}`)}>
              <Avatar avatar={character.avatar} name={character.name} size={36} />
            </button>
            <div className="bubble bot">{macroText(character.first_mes, { charName: character.name, userName: profile.nickname }) || `你好，我是${character.name}。有什么想聊的？`}</div>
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
                      m.content ? <RichMessage content={m.content} enabled={m.role === 'assistant' && (!!character.rich_ui || !!Object.keys(character.expression_images || {}).length)} /> : (m._ph ? <span className="typing"><span /><span /><span /></span> : '')
                    )}
                  </div>
                  {!m._ph && (
                    <div className="msg-actions" style={{ justifyContent: m.role === 'user' ? 'flex-start' : 'flex-end' }}>
                      {!isImage && m.type !== 'voice' && m.content && (
                        <button className="btn btn-icon btn-ghost btn-sm" title="复制" onClick={() => copyMessage(m.content)}><Icon name="copy" size={14} /></button>
                      )}
                      {!isImage && m.type !== 'voice' && m.content && (
                        <button className="btn btn-icon btn-ghost btn-sm" title="编辑" onClick={() => startEdit(m)}><Icon name="edit" size={14} /></button>
                      )}
                      {m.role === 'assistant' && m.content && (
                        <button className={`btn btn-icon btn-ghost btn-sm${speaking === m.id ? ' recording' : ''}`} title={speaking === m.id ? '停止朗读' : '朗读'} onClick={() => speak(m)}><Icon name="play" size={14} /></button>
                      )}
                      {m.role === 'assistant' && (
                        <button className="btn btn-icon btn-ghost btn-sm" title="从这条重新生成" disabled={streaming} onClick={() => send(false, { regenerateFrom: m.id })}><Icon name="refresh" size={14} /></button>
                      )}
                      <button className="btn btn-icon btn-ghost btn-sm" title="删除" onClick={() => deleteMessage(m.id)}><Icon name="trash" size={14} /></button>
                    </div>
                  )}
                  {(m.sibling_count || 0) > 1 && (
                    <div className="msg-swipe">
                      <button className="btn btn-icon btn-ghost btn-sm" title="上一个版本" disabled={(m.sibling_idx || 0) <= 0}
                        onClick={() => browseSibling(m, -1)}>‹</button>
                      <span>{(m.sibling_idx || 0) + 1}/{m.sibling_count}</span>
                      <button className="btn btn-icon btn-ghost btn-sm" title="下一个版本" disabled={(m.sibling_idx || 0) + 1 >= m.sibling_count}
                        onClick={() => browseSibling(m, 1)}>›</button>
                    </div>
                  )}
                  {editing?.id === m.id && (
                    <div className="msg-edit">
                      <textarea className="textarea" value={editing.content} autoFocus
                        onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
                      <div className="section-head" style={{ marginTop: 6, justifyContent: 'flex-end' }}>
                        <button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>取消</button>
                        <button className="btn btn-sm btn-primary" onClick={() => saveEdit(m)}>
                          {m.role === 'user' ? '保存并重新回复' : '保存'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>
      {notice && <div className="chat-notice">{notice}</div>}

      <div className="composer">
        <button className="composer-btn" onClick={() => fileInputRef.current?.click()} disabled={streaming} aria-label="发送图片"><Icon name="image" size={22} /></button>
        <textarea ref={textRef} rows={1} value={input} title="输入 @记住：xxx 可让角色记住" placeholder={recorder.recording ? '录音中，再次点击麦克风结束发送…' : '说点什么…'}
          onChange={(e) => { setInput(e.target.value); autoGrow(e.target); }}
          onFocus={() => setTimeout(() => bottomRef.current?.scrollIntoView({ block: 'end' }), 300)}
          onKeyDown={onKey}
        />
        <button className={`composer-btn${recorder.recording ? ' recording' : ''}`} onClick={toggleVoice} disabled={streaming} aria-label="语音"><Icon name="mic" size={22} /></button>
        {streaming ? (
          <button className="send-btn send-btn-stop" onClick={stopStream} aria-label="停止生成">
            <span className="stop-square" />
          </button>
        ) : (
          <button className="send-btn" onClick={() => send()} disabled={!input.trim()} aria-label="发送"><Icon name="send" size={20} /></button>
        )}
        <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={onPickImage} />
      </div>

      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}

      {sessionOpen && (
        <Modal title="会话管理" onClose={() => { setSessionOpen(false); setRenaming(null); }}>
          <div className="field-hint" style={{ marginBottom: 10 }}>
            一个角色可以有多个互不干扰的会话。
          </div>
          <button className="btn btn-primary" style={{ width: '100%', marginBottom: 12 }}
            onClick={() => { setSessionOpen(false); openNewConversation(); }}>
            ＋ 新建会话
          </button>
          {conversations.length === 0 && <div className="field-hint">还没有会话</div>}
          {conversations.map((c, i) => (
            <div key={c.id} className="list-item" style={{ marginBottom: 6 }}>
              {renaming === c.id ? (
                <>
                  <input className="input" autoFocus defaultValue={c.title}
                    onKeyDown={async (e) => {
                      if (e.key !== 'Enter') return;
                      const t = e.target.value.trim();
                      if (t) { await api.renameConversation(c.id, t); loadConvs(); }
                      setRenaming(null);
                    }} />
                  <button className="btn btn-sm" onClick={() => setRenaming(null)}>取消</button>
                </>
              ) : (
                <>
                  <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                    onClick={() => { openConv(c.id); setSessionOpen(false); }}>
                    <b>{c.title || `对话 ${conversations.length - i}`}</b>
                    <div className="field-hint">{c.message_count || 0} 条消息{c.summary ? ' · 已总结' : ''}</div>
                  </div>
                  <button className="btn btn-sm btn-ghost" title="重命名" onClick={() => setRenaming(c.id)}>改名</button>
                  <button className="btn btn-sm btn-ghost" title="删除"
                    onClick={async () => {
                      if (!confirm(`删除会话「${c.title || '未命名'}」？该会话的消息会一并删除。`)) return;
                      await api.deleteConversation(c.id);
                      if (convId === c.id) openConv(null);
                      loadConvs();
                    }}>删除</button>
                </>
              )}
            </div>
          ))}
        </Modal>
      )}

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
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start', gap: 10 }} onClick={() => { setSessionOpen(true); setMenuOpen(false); }}>
              <Icon name="chat" size={18} /> 会话管理
            </button>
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

      {greetingOpen && (
        <Modal title="选择开场白" onClose={() => setGreetingOpen(false)}>
          <div className="field-hint" style={{ marginBottom: 10 }}>这个角色有多条开场白，选一条开始（之后也能在会话管理里新建）。</div>
          {greetings.map((g, i) => (
            <button key={i} className="list-item" style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
              onClick={() => startWithGreeting(i)}>
              <div style={{ flex: 1, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{
                (() => { const t = macroText(g, { charName: character.name, userName: profile.nickname }); return t.length > 220 ? t.slice(0, 220) + '…' : t; })()
              }</div>
            </button>
          ))}
        </Modal>
      )}

      {genOpen && (
        <Modal title="生成图片" onClose={() => setGenOpen(false)}>
          <div className="field">
            <label>图片描述（可留空，将根据人设与对话自动生成）</label>
            <textarea className="textarea" value={genPrompt} onChange={(e) => setGenPrompt(e.target.value)} placeholder="例如：她在月光下的海边回头微笑…" />
          </div>
          <div className="field">
            <label>尺寸</label>
            <select className="select" value={genSize} onChange={(e) => setGenSize(e.target.value)}>
              <option value="1024x1024">1:1 方形 1024</option>
              <option value="832x1216">2:3 竖图</option>
              <option value="1216x832">3:2 横图</option>
              <option value="768x1024">3:4 竖图（小）</option>
              <option value="1024x768">4:3 横图（小）</option>
            </select>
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

      {inCall && <CallScreen character={character} conversationId={convId} onClose={() => { setInCall(false); if (convId) api.getMessages(convId).then((items) => setMessages(items.map((m) => ({ ...m, meta: safeMeta(m.meta) })))).catch(() => {}); }} />}

      {confirmState && <ConfirmDialog {...confirmState} onCancel={() => setConfirmState(null)} />}
      </div>
      {immersive && isMobile && profileOpen && <ImmersiveProfile character={character} profile={profile} onClose={() => setProfileOpen(false)} onEdit={() => { setProfileOpen(false); navigate(`/editor/${characterId}`); }} />}
    </div>
  );
}
