import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 本用例只需要 card.js 与 context.js 的纯函数，但 context.js 会经由
// db/repositories 打开数据库并执行迁移。ESM 的静态 import 会先于文件体执行，
// 因此这里改用动态 import，并在导入前把 MASK_DATA_DIR 指向临时目录，
// 避免 `npm test` 迁移并改动真实数据库 server/data/mask.db。
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-cardfeatures-test-'));
process.env.MASK_DATA_DIR = dir;
process.env.ELECTRON_NO_LISTEN = '1';

const [{ importCardObject, exportCardObject }, { buildSystem }, { parseCharacterCardText }] = await Promise.all([
  import('../server/card.js'), import('../server/chat/context.js'), import('../client/src/card.js'),
]);

test('角色卡粘贴识别与表现配置保留', () => {
  const raw = {
    spec: 'chara_card_v2',
    data: {
      name: '夜刃', description: '守夜人', first_mes: '晚上好',
      system_prompt: '保持神秘感', post_history_instructions: '不要机械分行',
      alternate_greetings: ['欢迎回来'],
      extensions: { mask: { chat_mode: 'novel', rich_ui: true, reply_language: 'en' } },
    },
  };
  const client = parseCharacterCardText(`\n\`\`\`json\n${JSON.stringify(raw)}\n\`\`\``);
  assert.equal(client.name, '夜刃');
  assert.equal(client.chat_mode, 'novel');
  assert.equal(client.rich_ui, true);
  const card = importCardObject(raw);
  assert.equal(card.reply_language, 'en');
  const exported = exportCardObject({ ...card, tags: [] });
  assert.equal(exported.data.extensions.mask.chat_mode, 'novel');
  assert.match(buildSystem({ ...card, nsfw: 0, rich_ui: 1 }, [], [], ''), /Reply language/);
});

test('post_history_instructions 参与上下文组装', () => {
  // 该字段此前导入时不读取、恒为空，而 buildSystem 一直在消费它
  const card = importCardObject({
    spec: 'chara_card_v2',
    data: { name: '甲', description: 'd', post_history_instructions: '每句不超过十个字' },
  });
  assert.equal(card.post_history_instructions, '每句不超过十个字');
  const sys = buildSystem({ ...card, nsfw: 0, rich_ui: 0 }, [], [], '');
  assert.match(sys, /每句不超过十个字/);
});
