// 全局成人向角色风格：控制语气、称呼、主动程度、节奏和用户自填的表达偏好。
// 只对 nsfw=1 且 minor=0 的成年角色生效；角色卡明确的边界与拒绝优先。
export const DEFAULT_ADULT_STYLE = {
  enabled: true,
  intensity: 'explicit',
  address: '',
  vocabulary: [],
  vocabularyMode: 'prefer',
  instructions: '保持成熟、主动、沉浸的成人角色扮演风格。用户明确表达同意后可以自然推进亲密剧情，但不要替用户决定动作，不要重复询问已经明确的同意，也不要用无关的消费次数或反复铺垫拖延。保留角色卡明确的禁止内容、拒绝信号、第三方边界和双方同意边界。',
};

export function normalizeAdultStyle(value) {
  const src = value && typeof value === 'object' ? value : {};
  const out = { ...DEFAULT_ADULT_STYLE, ...src };
  out.enabled = out.enabled !== false;
  out.intensity = ['suggestive', 'explicit', 'max'].includes(out.intensity) ? out.intensity : 'explicit';
  out.address = typeof out.address === 'string' ? out.address.trim().slice(0, 40) : '';
  out.instructions = typeof out.instructions === 'string'
    ? out.instructions.slice(0, 6000)
    : DEFAULT_ADULT_STYLE.instructions;
  // 用户自填的表达偏好，逐行一条。默认留空，不预置任何内容。
  out.vocabulary = Array.isArray(out.vocabulary)
    ? out.vocabulary.map((x) => String(x).trim()).filter(Boolean).slice(0, 200)
    : [];
  out.vocabularyMode = ['prefer', 'require'].includes(out.vocabularyMode) ? out.vocabularyMode : 'prefer';
  return out;
}

export function getAdultStyle(getSetting) {
  return normalizeAdultStyle(getSetting('adult_style', DEFAULT_ADULT_STYLE));
}

export function buildAdultStylePrompt(style) {
  const cfg = normalizeAdultStyle(style);
  if (!cfg.enabled) return '';
  const intensity = cfg.intensity === 'suggestive'
    ? '以暧昧和情感张力为主，避免突然升级。'
    : cfg.intensity === 'max'
    ? '保持高沉浸和积极推进，但仍遵守角色卡与双方明确边界。'
    : '保持成熟、直接和沉浸的成人角色扮演风格。';
  const address = cfg.address ? `全局称呼：优先称呼用户为「${cfg.address}」。` : '';
  const parts = ['【全局成人风格】', intensity, address, cfg.instructions];
  if (cfg.vocabulary.length) {
    const usage = cfg.vocabularyMode === 'require'
      ? '以下是用户指定的表达偏好，请主动使用；每条回复自然融入其中若干条，避免生硬堆砌或逐条罗列：'
      : '以下是用户偏好的表达词汇，可根据语境自然选用，不要为了用词而牺牲叙事连贯：';
    parts.push(`用户表达偏好：\n${cfg.vocabulary.join('\n')}\n${usage}`);
  }
  return parts.filter(Boolean).join('\n');
}
