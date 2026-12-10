// 回复字数上限：提示词 + 硬截断
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-len-'));
process.env.MASK_DATA_DIR = dir;
process.env.ELECTRON_NO_LISTEN = '1';

const { clampText } = await import('../server/chat/text.js');
const { buildSystem } = await import('../server/chat/context.js');

test('clampText：不超限时原样返回', () => {
  assert.equal(clampText('短句。', 200), '短句。');
  assert.equal(clampText('abc', 0), 'abc', '0 表示不限');
  assert.equal(clampText('abc', -5), 'abc');
  assert.equal(clampText('', 200), '');
});

test('clampText：在句末断开并补省略号', () => {
  const text = '第一句到这里结束。第二句还在继续写很多很多字。第三句也一样很长很长很长。';
  const out = clampText(text, 22);
  assert.ok(out.length <= 23, `实际 ${out.length}`);
  assert.ok(out.endsWith('…'));
  assert.ok(out.startsWith('第一句到这里结束。'));
});

test('clampText：没有句末标点时退到逗号，再不行硬切', () => {
  assert.ok(clampText('没有句号的超长句子，依然要断开它', 12).endsWith('…'));
  const hard = clampText('一二三四五六七八九十', 5);
  assert.equal(hard, '一二三四五…');
});

test('提示词里会写明字数上限', () => {
  const sys = buildSystem({ name: '林晚', nsfw: 0, minor: 0 }, [], [], '', '', null, null, { maxChars: 200 });
  assert.match(sys, /【篇幅】/);
  assert.match(sys, /200 字以内/);
});

test('不设上限时不注入篇幅指令', () => {
  const sys = buildSystem({ name: '林晚', nsfw: 0, minor: 0 }, [], [], '', '', null, null, { maxChars: 0 });
  assert.doesNotMatch(sys, /【篇幅】/);
});

test('清理临时目录', () => {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* 忽略 */ }
});
