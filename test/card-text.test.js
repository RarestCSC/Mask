// 文本格式解析与导出往返
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCardText, splitFrontMatter, isImageFile, isTextFile } from '../server/cardText.js';
import { cardToMarkdown, cardToPlainText } from '../server/cardExport.js';

test('JSON 角色卡正常解析', () => {
  const r = parseCardText(JSON.stringify({ spec: 'chara_card_v2', data: { name: 'A', description: 'd' } }), 'a.json');
  assert.equal(r.card.name, 'A');
});

test('顶层 JSON 数组按批量处理', () => {
  const r = parseCardText(JSON.stringify([{ name: 'A' }, { name: 'B' }]), 'many.json');
  assert.equal(r.batch.length, 2);
  assert.equal(r.batch[1].name, 'B');
});

test('YAML 角色卡正常解析', () => {
  const yaml = `spec: chara_card_v2\nspec_version: "2.0"\ndata:\n  name: 夜刃\n  description: 守夜人\n  personality: 沉默\n`;
  const r = parseCardText(yaml, 'card.yaml');
  assert.equal(r.card.name, '夜刃');
  assert.equal(r.card.description, '守夜人');
});

test('Markdown front-matter 元数据可解析', () => {
  const md = `---\nname: "林晚"\ndescription: 咖啡店老板\ntags: ["都市"]\n---\n\n# 林晚\n\n一些正文`;
  const r = parseCardText(md, 'card.md');
  assert.equal(r.card.name, '林晚');
  assert.deepEqual(r.card.tags, ['都市']);
});

test('Markdown 小标题形式的角色设定可解析', () => {
  const md = `## 名称\n林晚棠\n\n## 性格\n表面冷淡，内心敏感\n\n## 场景\n现代都市\n\n## 开场白\n……欢迎光临。\n`;
  const r = parseCardText(md, 'card.md');
  assert.ok(r.card, '应解析出卡片');
  assert.equal(r.card.name, '林晚棠');
  assert.equal(r.card.personality, '表面冷淡，内心敏感');
  assert.equal(r.card.first_mes, '……欢迎光临。');
});

test('无法识别时不报错，标记为可交给 AI 整理', () => {
  const r = parseCardText('就是一段随手写的设定，大概是这个人吧，没什么格式。', 'note.txt');
  assert.equal(r.card, undefined);
  assert.equal(r.needsAI, true);
  assert.ok(r.text.length > 0, '应保留原文供 AI 整理');
});

test('空文件与损坏 JSON 都不抛异常', () => {
  assert.equal(parseCardText('', 'a.txt').needsAI, true);
  const broken = parseCardText('{"name": "A", "desc"', 'b.json');
  assert.equal(broken.needsAI, true);
});

test('文件类型判定', () => {
  assert.equal(isImageFile('a.png', ''), true);
  assert.equal(isImageFile('a.webp', ''), true);
  assert.equal(isImageFile('a.json', 'application/json'), false);
  assert.equal(isTextFile('a.md'), true);
  assert.equal(isTextFile('a.YAML'), true);
});

test('导出的 Markdown 能被重新导入（往返一致）', () => {
  const char = {
    name: '林晚', description: '咖啡店老板', personality: '温柔但腹黑',
    scenario: '雨天', first_mes: '欢迎光临。', mes_example: '<START>\n{{user}}: hi\n{{char}}: 嗯',
    system_prompt: '保持人设', creator: 'me', tags: ['都市', '日常'],
  };
  const md = cardToMarkdown(char);
  const back = parseCardText(md, 'roundtrip.md');
  assert.ok(back.card, '导出的 MD 应能重新导入');
  assert.equal(back.card.name, '林晚');
  assert.equal(back.card.description, '咖啡店老板');
  assert.equal(back.card.personality, '温柔但腹黑');
  assert.equal(back.card.first_mes, '欢迎光临。');
  assert.deepEqual(back.card.tags.sort(), ['日常', '都市']);
});

test('导出的纯文本包含关键字段', () => {
  const txt = cardToPlainText({ name: '林晚', description: '咖啡店老板', tags: '["都市"]' });
  assert.match(txt, /【角色卡】林晚/);
  assert.match(txt, /【描述】/);
  assert.match(txt, /咖啡店老板/);
});
