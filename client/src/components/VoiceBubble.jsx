import React, { useRef, useState } from 'react';
import { audioUrl } from '../api.js';
import Icon from './Icons.jsx';

function fmt(s) {
  const n = Math.round(s || 0);
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

export default function VoiceBubble({ meta, text }) {
  const [playing, setPlaying] = useState(false);
  const [dur, setDur] = useState(meta && meta.dur ? meta.dur : 0);
  const audioRef = useRef();

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); }
    else { a.play().catch(() => {}); }
  };

  return (
    <div className="voice-bubble">
      <button className="voice-play" onClick={toggle} aria-label={playing ? '暂停' : '播放'}>
        <Icon name={playing ? 'stop' : 'play'} size={16} />
      </button>
      <div className="voice-meta">
        <span className="voice-dur">{fmt(dur)}″</span>
        {text && <span className="voice-text">{text}</span>}
      </div>
      {meta && meta.file && (
        <audio ref={audioRef} src={audioUrl(meta.file)} preload="metadata"
          onLoadedMetadata={(e) => setDur(e.target.duration)}
          onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} />
      )}
    </div>
  );
}
