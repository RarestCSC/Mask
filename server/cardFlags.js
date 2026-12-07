// 卡片安全标记识别：nsfw / minor
//
// 以前导入与 AI 建档都写死 minor=0，于是「14 岁少女 + NSFW」的卡能一路生成成
// 可用角色。这里统一识别，两个入口共用，避免各写一份正则。

const MINOR_PATTERNS = [
  /未(?:成)年|未成年|萝莉|正太|幼女|幼童/,
  /\b(?:loli|lolita|shota|underage|minor|child)\b/i,
  /(?:十[一二三四五]|1[0-7]|[4-9])\s*岁/,
  /(?:初中|小学)(?:生|妹|弟)/,
];

const NSFW_PATTERNS = /nsfw|18\+|r18|成人|色情|淫|肉|露骨|erotic|explicit|smut/i;

export function guessMinor(card) {
  const hay = [
    card?.name, card?.display_name,
    (card?.tags || []).join(','),
    card?.description, card?.personality, card?.scenario, card?.first_mes,
  ].filter(Boolean).join(' ');
  return MINOR_PATTERNS.some((re) => re.test(hay)) ? 1 : 0;
}

export function guessNsfw(card) {
  if (card?.adult) return 1;
  const hay = [
    (card?.tags || []).join(','),
    card?.description, card?.personality, card?.scenario,
  ].filter(Boolean).join(' ');
  return NSFW_PATTERNS.test(hay) ? 1 : 0;
}
