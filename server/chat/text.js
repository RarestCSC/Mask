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
