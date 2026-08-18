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

  const sec = Math.max(1, Math.round(dur || 1));
  // 微信宽度规则：基础 56 + 每秒 5，最大 240
  const width = Math.min(240, 56 + sec * 5);
  const showSec = playing ? Math.min(sec, pos || 0) : sec;

  return (
    <div className={`voice-bubble${playing ? ' playing' : ''}`} style={{ width: `${width}px` }}>
      <button className="voice-play" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
        {/* 微信风格：扬声器 + 三道声波（声波在播放时有脉冲动画） */}
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M9 4v12l-3-2H3V6h3l3-2zm1.5 1.2c.5 0 1 .4 1 1v7.6c0 .6-.5 1-1 1s-1-.4-1-1V6.2c0-.6.5-1 1-1zm3 2.4c.5 0 1 .4 1 1v2.8c0 .6-.5 1-1 1s-1-.4-1-1V8.6c0-.6.5-1 1-1zm3 2.4c.5 0 1 .4 1 1c0 .6-.5 1-1 1s-1-.4-1-1c0-.6.5-1 1-1z" />
        </svg>
      </button>
      <span className="voice-dur">{showSec}″</span>
      {meta && meta.file && (
        <audio
          ref={audioRef}
          src={audioUrl(meta.file)}
          preload="metadata"
          onLoadedMetadata={(e) => setDur(e.target.duration)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => { setPlaying(false); setPos(0); }}
          onTimeUpdate={(e) => setPos(e.target.currentTime)}
        />
      )}
    </div>
  );
}