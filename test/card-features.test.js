import test from 'node:test';
import assert from 'node:assert/strict';
import { importCardObject, exportCardObject } from '../server/card.js';
import { buildSystem } from '../server/chat/context.js';
import { parseCharacterCardText } from '../client/src/card.js';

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
