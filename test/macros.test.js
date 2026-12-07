// 宏替换回归：卡片里的 {{char}} / {{user}} 必须被展开
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-macro-'));
process.env.MASK_DATA_DIR = dir;
process.env.ELECTRON_NO_LISTEN = '1';

const { applyMacros, hasMacros } = await import('../server/chat/macros.js');
const { buildSystem } = await import('../server/chat/context.js');

test('{{char}} / {{user}} 及大小写、尖括号变体都能替换', () => {
  const out = applyMacros('{{char}}看着{{user}}笑了，<CHAR>和<USER>也一样，{{User}}和{{Char}}。', { charName: '林晚', userName: '陈墨' });
  assert.equal(out, '林晚看着陈墨笑了，林晚和陈墨也一样，陈墨和林晚。');
});

test('没有宏的文本原样返回（不误伤普通花括号）', () => {
  assert.equal(applyMacros('普通的一句话 {不怕}', { charName: 'A' }), '普通的一句话 {不怕}');
  assert.equal(applyMacros('', {}), '');
  assert.equal(applyMacros(null, {}), null);
});

test('名字里带 $ 不会被当成替换模式', () => {
  assert.equal(applyMacros('{{user}} 来了', { userName: '$&$1' }), '$&$1 来了');
});

test('hasMacros 能识别', () => {
  assert.equal(hasMacros('{{user}}'), true);
  assert.equal(hasMacros('<CHAR>'), true);
  assert.equal(hasMacros('没有'), false);
});

test('buildSystem 里的卡片字段会被展开（{{user}} 不再是占位符）', () => {
  const char = {
    name: '林晚',
    description: '{{char}}是酒吧老板，认识{{user}}三年了。',
    system_prompt: '称呼{{user}}为老板。',
    mes_example: '{{user}}: 在吗\n{{char}}: 在。',
    nsfw: 0, minor: 0,
  };
  const sys = buildSystem(char, [], [], '', '', null, { name: '陈墨' });
  assert.doesNotMatch(sys, /\{\{user\}\}|\{\{char\}\}/, '提示词里不应残留宏');
  assert.match(sys, /认识陈墨三年了/);
  assert.match(sys, /称呼陈墨为老板/);
  assert.match(sys, /陈墨: 在吗/);
});

test('没有填人设时 {{user}} 展开成「你」，不报错', () => {
  const sys = buildSystem({ name: '林晚', description: '{{user}}的房东', nsfw: 0, minor: 0 }, [], [], '', '', null, null);
  assert.match(sys, /你的房东/);
  assert.doesNotMatch(sys, /\{\{user\}\}/);
});

test('清理临时目录', () => {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* Windows 占用忽略 */ }
});
