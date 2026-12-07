import React, { useEffect, useRef, useState } from 'react';
import { api, audioUrl, callEvents, avatarUrl } from '../api.js';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';

function fmtDur(s) {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

// 微信样式通话页：背景虚化头像，顶部计时 + 最小化按钮（点击缩成浮窗），
// 中间头像+名字，底部三按钮（麦克风/挂断/扬声器）
export default function CallScreen({ character, conversationId, onClose }) {
  const [status, setStatus] = useState('connecting'); // connecting / active / error
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [micOn, setMicOn] = useState(true);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [minimized, setMinimized] = useState(false);
  const [lastUserText, setLastUserText] = useState('');
  const [lastBotText, setLastBotText] = useState('');
  const [fabPos, setFabPos] = useState(null); // 浮窗位置；null 表示默认右上角
  const fabDragRef = useRef({ startX: 0, startY: 0, originX: 0, originY: 0, moved: false });
  const sessionRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const rafRef = useRef(0);
  const audioRef = useRef(null);
  const queueRef = useRef([]);
  const speakingRef = useRef(false);
  const silenceAtRef = useRef(0);

  // 打断：停止当前播放并清空待播队列；notify=true 时同时通知服务端停止后续 TTS
  const interruptPlayback = (notify) => {
    queueRef.current = [];
    if (audioRef.current) {
      try { audioRef.current.pause(); } catch { /* 忽略 */ }
      audioRef.current = null;
    }
    if (notify && sessionRef.current) api.interruptCall(sessionRef.current).catch(() => {});
  };

  const playQueue = () => {
    if (audioRef.current || !queueRef.current.length) return;
    const { file } = queueRef.current.shift();
    const a = new Audio(audioUrl(file));
    a.muted = !speakerOn;
    audioRef.current = a;
    a.onended = () => { audioRef.current = null; playQueue(); };
    a.onerror = () => { audioRef.current = null; playQueue(); };
    a.play().catch(() => { audioRef.current = null; playQueue(); });
  };

  // 通话计时：连接成功后每秒累加
  useEffect(() => {
    if (status !== 'active') return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((tr) => { tr.enabled = next; });
    }
  };

  const toggleSpeaker = () => {
    const next = !speakerOn;
    setSpeakerOn(next);
    if (audioRef.current) audioRef.current.muted = !next;
  };

  const hangup = () => {
    try { recorderRef.current && recorderRef.current.stop(); } catch { /* 忽略 */ }
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    if (audioRef.current) audioRef.current.pause();
    if (sessionRef.current) api.stopCall(sessionRef.current).catch(() => {});
    onClose();
  };

  // 浮窗拖动：pointer events，比 mouse events 更适合触屏+鼠标
  const onFabPointerDown = (e) => {
    // 排除点中挂断按钮（由按钮自己处理）
    if (e.target.closest('.call-mini-hangup')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = e.currentTarget.getBoundingClientRect();
    fabDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: el.left,
      originY: el.top,
      moved: false,
    };
  };

  const onFabPointerMove = (e) => {
    if (e.buttons === 0) return;
    const dx = e.clientX - fabDragRef.current.startX;
    const dy = e.clientY - fabDragRef.current.startY;
    if (!fabDragRef.current.moved && Math.abs(dx) + Math.abs(dy) > 5) {
      fabDragRef.current.moved = true;
    }
    if (!fabDragRef.current.moved) return;
    const el = e.currentTarget;
    const elW = el.offsetWidth;
    const elH = el.offsetHeight;
    const maxX = window.innerWidth - elW - 8;
    const maxY = window.innerHeight - elH - 8;
    const newX = Math.max(8, Math.min(maxX, fabDragRef.current.originX + dx));
    const newY = Math.max(8, Math.min(maxY, fabDragRef.current.originY + dy));
    setFabPos({ x: newX, y: newY });
  };

  const onFabPointerUp = (e) => {
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
  };

  const onFabClick = () => {
    // 拖动过的点击不恢复全屏（避免误触）
    if (!fabDragRef.current.moved) setMinimized(false);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('当前环境无法访问麦克风：手机端浏览器需通过 HTTPS 安全连接访问');
        setStatus('error');
        return;
      }
      try {
        // 传入当前会话：以前不传，每通电话都会新建一个「语音通话」会话，
        // 聊完在正常聊天里看不到内容。
        const r = await api.startCall(character.id, conversationId);
        if (cancelled) return;
        sessionRef.current = r.sessionId;

        callEvents(r.sessionId, {
          onAsr: (text) => setLastUserText(text || ''),
          onAudio: (d) => {
            queueRef.current.push(d);
            playQueue();
          },
          onText: (text) => setLastBotText((cur) => (cur ? `${cur}\n${text}` : text)),
          onError: (m) => { setError(m); setStatus('error'); },
        });

        // 约束回声消除/降噪/自动增益：外放时不做这件事，ASR 会把角色的话再识别成用户输入
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
        const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        recorderRef.current = rec;

        let currentChunks = []; // 当前段累积的 blob（stop 后拼成完整录音）

        rec.ondataavailable = (e) => {
          if (e.data.size > 0) currentChunks.push(e.data);
        };

        // stop 后：把当前段（完整 webm/mp4）发给后端转写，然后重新开始录下一段
        rec.onstop = () => {
          if (currentChunks.length && sessionRef.current && !cancelled) {
            const blob = new Blob(currentChunks, { type: mimeType || 'audio/webm' });
            currentChunks = [];
            api.sendCallAudio(sessionRef.current, blob, true).catch(() => {});
          }
          if (!cancelled && recorderRef.current === rec) {
            try { rec.start(); } catch { /* 忽略 */ }
          }
        };

        rec.start(); // 不带 timeslice，整段录制（避免每 400ms 产生带独立文件头的片段）

        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const tick = () => {
          if (cancelled) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
          const rms = Math.sqrt(sum / data.length);
          const speaking = rms > 0.02;
          const now = Date.now();
          if (speaking) {
            // 用户开口就打断角色：停掉当前播放 + 清队列 + 通知服务端别再合成后面的分句
            if (!speakingRef.current) {
              interruptPlayback(true);
              setLastBotText('');
            }
            speakingRef.current = true; silenceAtRef.current = 0;
          } else if (speakingRef.current) {
            if (!silenceAtRef.current) silenceAtRef.current = now;
            else if (now - silenceAtRef.current > 900) {
              speakingRef.current = false;
              silenceAtRef.current = 0;
              // 停止当前段 → 触发 ondataavailable + onstop（发送完整段 + 重新开始）
              try { rec.stop(); } catch { /* 忽略 */ }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        setStatus('active');
      } catch (e) {
        if (!cancelled) {
          setError('无法访问麦克风：' + (e && e.message));
          setStatus('error');
        }
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      try { recorderRef.current && recorderRef.current.stop(); } catch { /* 忽略 */ }
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioRef.current) audioRef.current.pause();
      if (sessionRef.current) api.stopCall(sessionRef.current).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const timerLabel = status === 'connecting' ? '正在连接…' : status === 'error' ? '已断开' : fmtDur(elapsed);
  const bgUrl = avatarUrl(character.avatar);

  // 浮窗模式：缩小到右上角，可拖动改变位置，点击恢复全屏
  if (minimized) {
    const fabStyle = fabPos ? { left: `${fabPos.x}px`, top: `${fabPos.y}px`, right: 'auto' } : undefined;
    return (
      <div
        className={`call-mini-fab${fabDragRef.current.moved ? ' dragging' : ''}`}
        style={fabStyle}
        onPointerDown={onFabPointerDown}
        onPointerMove={onFabPointerMove}
        onPointerUp={onFabPointerUp}
        onPointerCancel={onFabPointerUp}
        onClick={onFabClick}
        role="button"
        aria-label="恢复通话"
      >
        <Avatar avatar={character.avatar} name={character.name} size={32} />
        <div className="call-mini-info">
          <div className="call-mini-name">{character.name}</div>
          <div className="call-mini-timer">{timerLabel}</div>
        </div>
        <button className="call-mini-hangup" onClick={(e) => { e.stopPropagation(); hangup(); }} aria-label="挂断">
          <svg width="14" height="14" viewBox="0 0 26 26" fill="none"><path d="M5 6c-1 0-2 1-2 2v2c0 7 6 13 13 13h2c1 0 2-1 2-2v-2c0-.6-.4-1-1-1.2l-4-1c-.5-.1-1 .1-1.4.5l-1.5 1.5c-3-1.5-5.4-4-7-7l1.5-1.5c.4-.4.6-.9.5-1.4l-1-4C6.2 6.4 5.7 6 5 6z" fill="#fff" /></svg>
        </button>
      </div>
    );
  }

  return (
    <div className="call-screen">
      {bgUrl && <div className="call-bg" style={{ backgroundImage: `url(${bgUrl})` }} />}
      <div className="call-bg-overlay" />

      <div className="call-top">
        <div className="call-top-spacer" />
        <div className="call-timer">{timerLabel}</div>
        <button className="call-top-btn" aria-label="缩小浮窗" onClick={() => setMinimized(true)}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 8l4 4 4-4" />
          </svg>
        </button>
      </div>

      <div className="call-center">
        <Avatar avatar={character.avatar} name={character.name} size={104} />
        <div className="call-name">{character.name}</div>
        {error && <div className="call-msg">{error}</div>}
        {!error && (lastUserText || lastBotText) && (
          <div className="call-subtitle">
            {lastUserText && <div className="call-subtitle-me">我：{lastUserText}</div>}
            {lastBotText && <div className="call-subtitle-bot">{lastBotText.slice(-80)}</div>}
          </div>
        )}
        {!error && !lastUserText && !lastBotText && status === 'active' && (
          <div className="call-subtitle"><div className="call-subtitle-bot">说话就会自动接话…</div></div>
        )}
      </div>

      <div className="call-bottom">
        <button className={`call-circle-btn ${micOn ? '' : 'off'}`} onClick={toggleMic} aria-label="麦克风">
          <Icon name={micOn ? 'mic' : 'mic-off'} size={24} />
        </button>
        <button className="call-circle-btn hangup" onClick={hangup} aria-label="挂断">
          <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
            <path d="M5 6c-1 0-2 1-2 2v2c0 7 6 13 13 13h2c1 0 2-1 2-2v-2c0-.6-.4-1-1-1.2l-4-1c-.5-.1-1 .1-1.4.5l-1.5 1.5c-3-1.5-5.4-4-7-7l1.5-1.5c.4-.4.6-.9.5-1.4l-1-4C6.2 6.4 5.7 6 5 6z" fill="white" />
          </svg>
        </button>
        <button className={`call-circle-btn ${speakerOn ? '' : 'off'}`} onClick={toggleSpeaker} aria-label="扬声器">
          <Icon name={speakerOn ? 'speaker' : 'speaker-off'} size={24} />
        </button>
      </div>
      <div className="call-labels">
        <div className="call-label">{micOn ? '麦克风已开' : '麦克风已关'}</div>
        <div className="call-label">{status === 'active' ? '挂断' : '取消'}</div>
        <div className="call-label">{speakerOn ? '扬声器已开' : '扬声器已关'}</div>
      </div>
    </div>
  );
}