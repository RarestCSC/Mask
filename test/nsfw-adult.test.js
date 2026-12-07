// NSFW / 成人向链路：开关、护栏、卡片成人设定注入
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-nsfw-test-'));
process.env.MASK_DATA_DIR = dir;
process.env.ELECTRON_NO_LISTEN = '1';

const [{ importCardObject, normalizeAdult }, { buildSystem }] = await Promise.all([
  import('../server/card.js'), import('../server/chat/context.js'),
]);

const base = { name: '林晚棠', description: '酒馆老板', personality: '慢热', scenario: '听雨酒馆' };

test('开启 NSFW 时给出成人内容指引，并解除卡片样板话的限制', () => {
  const sys = buildSystem({ ...base, nsfw: 1, minor: 0 }, [], [], '');
  assert.match(sys, /已开启成人内容/);
  // 不应再把暴力/血腥与色情捆绑禁止
  assert.doesNotMatch(sys, /禁止描写成人、色情、暴力、血腥/);
  // 必须显式声明覆盖卡片里的通用免责声明
  assert.match(sys, /与本条冲突时以本条为准/);
});

test('未开启 NSFW 时不引入色情描写，但保留普通暧昧与张力', () => {
  const sys = buildSystem({ ...base, nsfw: 0, minor: 0 }, [], [], '');
  assert.match(sys, /未开启成人内容/);
  assert.match(sys, /暧昧氛围、冲突与剧情张力不受此限制/);
});

test('minor 标记为硬性护栏：即使 nsfw=1 也不放开成人内容', () => {
  const sys = buildSystem({ ...base, nsfw: 1, minor: 1 }, [], [], '');
  assert.match(sys, /被标记为未成年/);
  assert.match(sys, /不得出现任何性化、成人或色情内容/);
  assert.doesNotMatch(sys, /已开启成人内容/);
});

test('角色卡自带的成人向设定会进入提示词（此前完全不生效）', () => {
  const card = importCardObject({
    spec: 'chara_card_v2',
    data: {
      ...base,
      extensions: {
        adult: {
          kinks: ['慢节奏', '支配'],
          kinks_limit: ['公开场合'],
          consent: '双方明确同意，可随时中止',
          progression: '从陌生人到亲密，按剧情自然推进',
        },
      },
    },
  });
  assert.ok(card.adult, '导入时应抽出成人向设定');
  const sys = buildSystem({ ...base, nsfw: 1, minor: 0, adult: JSON.stringify(card.adult.json) }, [], [], '');
  assert.match(sys, /成人向设定（来自角色卡）/);
  assert.match(sys, /慢节奏/);
  assert.match(sys, /支配/);
  assert.match(sys, /公开场合/);
  assert.match(sys, /可随时中止/);
});

test('成人向设定可从 raw_card 兜底读取（兼容仅有原始 JSON 的旧卡片）', () => {
  const raw = { spec: 'chara_card_v2', data: { ...base, extensions: { adult: '偏好缓慢推进的关系发展' } } };
  const sys = buildSystem({ ...base, nsfw: 1, minor: 0, raw_card: JSON.stringify(raw) }, [], [], '');
  assert.match(sys, /偏好缓慢推进的关系发展/);
});

test('未开启 NSFW 时不注入成人向设定', () => {
  const raw = { spec: 'chara_card_v2', data: { ...base, extensions: { adult: '不应出现' } } };
  const sys = buildSystem({ ...base, nsfw: 0, minor: 0, raw_card: JSON.stringify(raw) }, [], [], '');
  assert.doesNotMatch(sys, /不应出现/);
});

test('本轮明确同意时覆盖拖延门槛，但不覆盖未成年护栏', () => {
  const fast = buildSystem({ ...base, nsfw: 1, minor: 0, system_prompt: '需要三次加钟后才能继续' }, [], [], '', '我明确同意露骨继续，不要再铺垫');
  assert.match(fast, /本轮明确同意/);
  assert.match(fast, /不要重复询问同意/);
  const minor = buildSystem({ ...base, nsfw: 1, minor: 1 }, [], [], '', '我明确同意露骨继续');
  assert.doesNotMatch(minor, /本轮明确同意/);
  assert.match(minor, /被标记为未成年/);
});

test('成人向字段支持字符串、对象与嵌套结构', () => {
  assert.equal(normalizeAdult({ adult: '自由文本' }, {}).text, '自由文本');
  const nested = normalizeAdult({ adult: { dynamics: { dominant: '角色主导' }, limits: ['不使用武器'] } }, {});
  assert.match(nested.text, /角色主导/);
  assert.match(nested.text, /不使用武器/);
  // SillyTavern 风格的 sexual_content 也应被识别
  assert.ok(normalizeAdult({}, { sexual_content: ' consensual adult content ' }));
  // 没有成人字段时返回 null
  assert.equal(normalizeAdult({}, {}), null);
});

test('post_history_instructions 仍在上下文里', () => {
  const sys = buildSystem({ ...base, nsfw: 1, post_history_instructions: '每句不超过十个字' }, [], [], '');
  assert.match(sys, /每句不超过十个字/);
});
