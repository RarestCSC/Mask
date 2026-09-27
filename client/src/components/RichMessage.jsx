import React from 'react';

function renderInline(text) {
  const parts = [];
  let rest = text;
  const token = /\[progress\s+label="([^"]*)"\s+value="([\d.]+)"\s+max="([\d.]+)"\s*\]|\[status\]([\s\S]*?)\[\/status\]|\[expression=([a-z0-9_-]+)\]/i;
  while (rest) {
    const match = rest.match(token);
    if (!match) { parts.push(rest); break; }
    if (match.index) parts.push(rest.slice(0, match.index));
    if (match[5] !== undefined) {
      // 立绘由聊天背景层显示；回复里不重复展示控制标签。
    } else if (match[4] !== undefined) {
      parts.push(<div className="rich-status" key={`status-${parts.length}`}>{match[4].trim()}</div>);
    } else {
      const max = Math.max(1, Number(match[3]));
      const value = Math.max(0, Math.min(max, Number(match[2])));
      parts.push(<div className="rich-progress" key={`progress-${parts.length}`}>
        <div className="rich-progress-head"><span>{match[1]}</span><span>{match[2]} / {match[3]}</span></div>
        <div className="rich-progress-track"><div style={{ width: `${(value / max) * 100}%` }} /></div>
      </div>);
    }
    rest = rest.slice(match.index + match[0].length);
  }
  return parts;
}

export default function RichMessage({ content, enabled }) {
  if (!enabled) return content;
  return <div className="rich-message">{renderInline(content)}</div>;
}
