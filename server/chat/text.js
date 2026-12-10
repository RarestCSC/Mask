// 按句子与次要标点切分长文本，供文字回复和语音合成复用。
export function splitTextSegments(text, maxLen = 50) {
  if (!text || text.length <= maxLen) return [text];
  const sentences = (text.match(/[^.。！？!?]+[.。！？!?]*/g) || []).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return [text.slice(0, maxLen)];

  const segments = [];
  let current = '';
  for (const s of sentences) {
    if (s.length > maxLen) {
      if (current) { segments.push(current); current = ''; }
      let rest = s;
      while (rest.length > maxLen) {
        const part = rest.slice(0, maxLen);
        const cutIdx = Math.max(part.lastIndexOf('，'), part.lastIndexOf(','), part.lastIndexOf('；'), part.lastIndexOf(';'), part.lastIndexOf('：'), part.lastIndexOf(':'));
        if (cutIdx > maxLen * 0.5) {
          segments.push(rest.slice(0, cutIdx + 1));
          rest = rest.slice(cutIdx + 1).trim();
        } else {
          segments.push(part);
          rest = rest.slice(maxLen).trim();
        }
      }
      if (rest) current = rest;
      continue;
    }
    if ((current + s).length <= maxLen) {
      current += s;
    } else {
      if (current) segments.push(current);
      current = s;
    }
  }
  if (current) segments.push(current);
  return segments;
}

// 按字数上限截断：优先在句末/分句处断开，实在找不到才硬切。
// 用于「回复不超过 N 字」这种硬要求，避免模型写成长篇。
export function clampText(text, maxChars) {
  const limit = Number(maxChars);
  if (!Number.isFinite(limit) || limit <= 0) return text;
  const src = String(text || '');
  if (src.length <= limit) return src;
  const head = src.slice(0, limit);
  // 从后往前找最近的句末标点（含收尾的引号/括号）
  const stops = /[。！？!?…」”"'）)]/g;
  let cut = -1;
  let m;
  while ((m = stops.exec(head)) !== null) cut = m.index;
  if (cut >= limit * 0.4) {
    return `${head.slice(0, cut + 1).trimEnd()}…`;
  }
  // 退一步找逗号/分号
  const soft = Math.max(head.lastIndexOf('，'), head.lastIndexOf('、'), head.lastIndexOf('；'), head.lastIndexOf(','));
  if (soft >= limit * 0.5) return `${head.slice(0, soft + 1).trimEnd()}…`;
  return `${head.trimEnd()}…`;
}
