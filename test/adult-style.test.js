import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAdultStyle, buildAdultStylePrompt, DEFAULT_ADULT_STYLE } from '../server/adultStyle.js';

test('词库默认为空，不预置任何内容', () => {
  assert.deepEqual(DEFAULT_ADULT_STYLE.vocabulary, []);
  assert.equal(buildAdultStylePrompt(undefined).includes('用户表达偏好'), false);
});

test('用户自填词库会进入提示词', () => {
  const p = buildAdultStylePrompt({ vocabulary: ['称呼A', '语气B'] });
  assert.match(p, /用户表达偏好/);
  assert.match(p, /称呼A/);
  assert.match(p, /语气B/);
});

test('词库使用方式可切换 prefer / require', () => {
  assert.match(buildAdultStylePrompt({ vocabulary: ['x'], vocabularyMode: 'prefer' }), /可根据语境自然选用/);
  assert.match(buildAdultStylePrompt({ vocabulary: ['x'], vocabularyMode: 'require' }), /请主动使用/);
});

test('词库输入会被清洗：去空行、去首尾空格、限长 200 条', () => {
  const n = normalizeAdultStyle({ vocabulary: ['  a  ', '', '   ', 'b', ...Array.from({ length: 300 }, (_, i) => `t${i}`)] });
  assert.deepEqual(n.vocabulary.slice(0, 2), ['a', 'b'], '空行与首尾空格应被清除');
  assert.equal(n.vocabulary.length, 200, '最多保留 200 条');
});

test('非法 vocabulary 输入回落为空数组', () => {
  assert.deepEqual(normalizeAdultStyle({ vocabulary: 'not-an-array' }).vocabulary, []);
  assert.deepEqual(normalizeAdultStyle({}).vocabulary, []);
});

test('关闭全局风格时不注入任何成人风格内容', () => {
  assert.equal(buildAdultStylePrompt({ enabled: false, vocabulary: ['x'], address: 'y' }), '');
});

test('非法 vocabularyMode 回落为 prefer', () => {
  assert.equal(normalizeAdultStyle({ vocabularyMode: 'bogus' }).vocabularyMode, 'prefer');
});