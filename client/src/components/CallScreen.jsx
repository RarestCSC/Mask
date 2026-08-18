import React, { useEffect, useRef, useState } from 'react';
import { api, audioUrl, callEvents } from '../api.js';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';

export default function CallScreen({ character, onClose }) {
  const [status, setStatus] = useState('connecting'); // connecting / active
  const [roleText, setRoleText] = useState('');
  const [myText, setMyText] = useState('');
  const [error, setError] = useState('');
  const sessionRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const rafRef = useRef(0);
  const audioRef = useRef(null);
  const queueRef = useRef([]);
  const speakingRef = useRef(false);
  const silenceAtRef = useRef(0);

  const playQueue = () => {
    if (audioRef.current || !queueRef.current.length) return;
    const { file, text } = queueRef.current.shift();
    setRoleText(text || '');
    const a = new Audio(audioUrl(file));
    audioRef.current = a;
    a.onended = () => { audioRef.current = null; playQueue(); };
    a.onerror = () => { audioRef.current = null; playQueue(); };
    a.play().catch(() => { audioRef.current = null; playQueue(); });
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
        const r = await api.startCall(character.id);
        if (cancelled) return;
        sessionRef.current = r.sessionId;

        callEvents(r.sessionId, {
          onAsr: (t) => setMyText(t),
          onAudio: (d) => { queueRef.current.push(d); playQueue(); },
          onText: (t) => setRoleText(t),
          onError: (m) => setRoleText('出错了：' + m),
        });

        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
        const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        recorderRef.current = rec;
        rec.ondataavailable = (e) => {
          if (e.data.size > 0 && sessionRef.current) {
            api.sendCallAudio(sessionRef.current, e.data, false).catch(() => {});
          }
        };
        rec.start(400);

        // VAD：RMS 能量检测，静默 > 900ms 判定一句话结束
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
          if (speaking) { speakingRef.current = true; silenceAtRef.current = 0; }
          else if (speakingRef.current) {
            if (!silenceAtRef.current) silenceAtRef.current = now;
            else if (now - silenceAtRef.current > 900) {
              speakingRef.current = false;
              silenceAtRef.current = 0;
              if (sessionRef.current) api.sendCallAudio(sessionRef.current, null, true).catch(() => {});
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
      try { recorderRef.current && recorderRef.current.stop(); } catch {}
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioRef.current) audioRef.current.pause();
      if (sessionRef.current) api.stopCall(sessionRef.current).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="call-screen">
      <div className="call-top">
        <span className="call-status">{status === 'connecting' ? '连接中…' : status === 'error' ? '连接失败' : '通话中'}</span>
      </div>
      <Avatar avatar={character.avatar} name={character.name} size={96} />
      <div className="call-name">{character.name}</div>
      <div className="call-subtitle">{error || roleText || (status === 'connecting' ? '正在建立连接…' : '开始说话吧')}</div>
      {myText && <div className="call-mytext">「{myText}」</div>}
      <div className="call-actions">
        <button className="call-hangup" onClick={onClose} aria-label="挂断"><Icon name="phone" size={26} /></button>
      </div>
    </div>
  );
}
