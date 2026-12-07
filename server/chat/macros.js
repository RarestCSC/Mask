// SillyTavern 角色卡里的宏：{{char}} / {{user}}（也兼容 <CHAR> <USER> 大小写变体）
//
// 之前 Mask 完全没做替换：卡片开场白写「（{{user}}，你回来了）」，
// 聊天里就原样显示一堆大括号。用户以为角色"认得"自己，其实模型看到的是占位符。

const CHAR_TOKENS = ['{{char}}', '{{Char}}', '<char>', '<CHAR>'];
const USER_TOKENS = ['{{user}}', '{{User}}', '<user>', '<USER>'];

function replaceAll(text, tokens, value) {
  let out = text;
  for (const token of tokens) {
    if (!out.includes(token)) continue;
    // 用函数做替换，避免 value 里的 $& $1 之类被当成替换模式
    out = out.split(token).join(value);
  }
  return out;
}

export function applyMacros(text, { charName = '', userName = '你' } = {}) {
  if (typeof text !== 'string' || (!text.includes('{{') && !text.includes('<'))) return text;
  let out = replaceAll(text, CHAR_TOKENS, charName || '角色');
  out = replaceAll(out, USER_TOKENS, userName || '你');
  return out;
}

export function hasMacros(text) {
  if (typeof text !== 'string') return false;
  return [...CHAR_TOKENS, ...USER_TOKENS].some((token) => text.includes(token));
}
