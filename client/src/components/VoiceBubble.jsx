import React, { useEffect, useRef, useState } from 'react';
import { audioUrl } from '../api.js';

// 微信样式语音条：按时长变宽的绿色长条 + 声波图标 + 时长数字
// 不显示 ASR 识别文字（语音就是语音），播放时显示已播时长
export default function VoiceBubble({ meta }) {
  const [playing, setPlaying] = useState(false);
  const [dur, setDur] = useState(meta && meta.dur ? meta.dur : 0);
  const [pos, setPos] = useState(0); // 已播放秒数（播放中）
  const audioRef = useRef();

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) a.pause();
    else a.play().catch(() => {});
  };

  const sec = Math.max(1, Math.round(Number.isFinite(dur) && dur ? dur : 1));
  // 微信宽度规则：基础 50 + 每秒 7，最大 240
  const width = Math.min(240, 50 + sec * 7);
  const showSec = playing ? Math.min(sec, pos || 0) : sec;

  return (
    <div className={`voice-bubble${playing ? ' playing' : ''}`} style={{ width: `${width}px` }}>
      <button className="voice-play" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
        {/* 微信风格：扬声器 + 三道声波（lucide volume-2，stroke 描边更细腻） */}
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {/* 扬声器 */}
          <path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor" stroke="none" />
          {/* 声波 */}
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </svg>
      </button>
      <span className="voice-dur">{showSec}″</span>
      {meta && meta.file && (
        <audio
          ref={audioRef}
          src={audioUrl(meta.file)}
          preload="metadata"
          onLoadedMetadata={(e) => { if (Number.isFinite(e.target.duration)) setDur(e.target.duration); }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setPos(0); }}
          onTimeUpdate={(e) => setPos(e.target.currentTime)}
        />
      )}
    </div>
  );
}