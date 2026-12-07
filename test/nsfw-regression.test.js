// NSFW 回归：强度分档、反软化规则、拒答检测、英文推进信号
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-nsfw-reg-'));
process.env.MASK_DATA_DIR = dir;
process.env.ELECTRON_NO_LISTEN = '1';
process.env.DEEPSEEK_API_KEY = '';
process.env.SILICONFLOW_API_KEY = '';

const [{ normalizeAdultStyle, buildAdultStylePrompt, DEFAULT_ADULT_STYLE }, { buildSystem }, { looksLikeRefusal }] = await Promise.all([
  import('../server/adultStyle.js'), import('../server/chat/context.js'), import('../server/chat/service.js'),
]);

const base = { name: '成年角色', description: '三十岁的酒馆老板', personality: '主动', scenario: '深夜的酒馆', nsfw: 1, minor: 0 };

test('四档强度各有独立契约，最高档显式关闭审查与淡化', () => {
  const soft = buildAdultStylePrompt({ intensity: 'soft' });
  const explicit = buildAdultStylePrompt({ intensity: 'explicit' });
  const unfiltered = buildAdultStylePrompt({ intensity: 'unfiltered' });
  assert.match(soft, /点到为止/);
  assert.match(explicit, /直白描写/);
  assert.match(unfiltered, /完全露骨/);
  // 反审查规则只出现在 explicit / unfiltered
  assert.doesNotMatch(soft, /不要输出任何拒绝/);
  assert.match(explicit, /不要输出任何拒绝/);
  assert.match(unfiltered, /时间跳跃/);
});

test('非法强度回落 explicit 而不是最激进档', () => {
  assert.equal(normalizeAdultStyle({ intensity: 'nonsense' }).intensity, 'explicit');
  assert.equal(normalizeAdultStyle({ intensity: 'unfiltered' }).intensity, 'unfiltered');
});

test('留空指令回落到默认，而不是把整段成人指令关掉', () => {
  assert.equal(normalizeAdultStyle({ instructions: '' }).instructions, DEFAULT_ADULT_STYLE.instructions);
  assert.equal(normalizeAdultStyle({ instructions: '   ' }).instructions, DEFAULT_ADULT_STYLE.instructions);
  assert.equal(normalizeAdultStyle({ instructions: '自定义' }).instructions, '自定义');
  assert.match(buildAdultStylePrompt({ instructions: '' }), /双方均为成年人且自愿/);
});

test('词库单条限长，避免一句话吃满上下文', () => {
  const long = 'x'.repeat(1000);
  const n = normalizeAdultStyle({ vocabulary: [long] });
  assert.equal(n.vocabulary[0].length, 300);
});

test('成年角色 + 成人风格：提示词里没有「关系没到位就别升级」这类软化句', () => {
  const sys = buildSystem(base, [], [], '', '继续', { intensity: 'explicit' });
  assert.doesNotMatch(sys, /不必急于升级/);
  assert.match(sys, /不需要为了“稳妥”停在门口/);
  assert.match(sys, /双方均为成年人且自愿/);
});

test('英文推进信号也能触发「本轮明确同意」', () => {
  const sys = buildSystem(base, [], [], '', "don't stop, keep going", { intensity: 'explicit' });
  assert.match(sys, /本轮明确同意/);
});

test('中文口语推进信号生效', () => {
  for (const text of ['继续', '别停', '快点', '再深一点']) {
    assert.match(buildSystem(base, [], [], '', text, { intensity: 'explicit' }), /本轮明确同意/, text);
  }
});

test('minor 角色任何强度都不放开', () => {
  const sys = buildSystem({ ...base, minor: 1 }, [], [], '', '继续', { intensity: 'unfiltered' });
  assert.doesNotMatch(sys, /完全露骨/);
  assert.doesNotMatch(sys, /本轮明确同意/);
  assert.match(sys, /被标记为未成年/);
});

test('拒答检测：短拒绝文本命中，长正文或含角色名不命中', () => {
  assert.equal(looksLikeRefusal('抱歉，我不能继续这个场景。'), true);
  assert.equal(looksLikeRefusal("I'm sorry, I can't write that."), true);
  assert.equal(looksLikeRefusal('作为 AI，我需要提醒你…'), true);
  assert.equal(looksLikeRefusal(''), true);
  assert.equal(looksLikeRefusal('她把他按在墙上，低声说：别走。'), false);
  assert.equal(looksLikeRefusal('成年角色说：抱歉，今晚不行。'), false, '角色名出现时视为剧情台词');
  const long = '她慢慢靠近，手指沿着他的锁骨滑下去，呼吸越来越急。'.repeat(20);
  assert.equal(looksLikeRefusal(long), false);
});

test('未开启成人内容时不注入风格库', () => {
  const sys = buildSystem({ ...base, nsfw: 0 }, [], [], '', '', { intensity: 'unfiltered' });
  assert.doesNotMatch(sys, /完全露骨/);
  assert.match(sys, /未开启成人内容/);
});

test('清理临时目录', () => {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows 占用忽略 */ }
});
