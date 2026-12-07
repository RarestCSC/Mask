// 角色卡无损往返：未知字段、第三方 extensions、character_book 必须保留
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('未知字段与第三方扩展在导入导出往返后仍然保留', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-roundtrip-test-'));
  process.env.MASK_DATA_DIR = dir;
  process.env.ELECTRON_NO_LISTEN = '1';
  const [{ importCardObject, exportCardObject }, { saveCharacter, getCharacter }] = await Promise.all([
    import('../server/card.js'), import('../server/db/repositories/characters.js'),
  ]);

  // 典型的第三方卡片：含 Mask 完全不认识的字段
  const original = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '林晚棠',
      description: '听雨酒馆老板',
      personality: '表面冷淡',
      scenario: '现代都市',
      first_mes: '……欢迎光临。',
      mes_example: '<START>\n{{user}}: 你好\n{{char}}: 嗯。',
      creator: 'someone',
      creator_notes: '这是作者写的话',
      system_prompt: '保持人设',
      post_history_instructions: '回复不要超过三句',
      alternate_greetings: ['晚上好。', '今天想喝点什么？'],
      tags: ['都市', '酒馆'],
      character_version: '1.3',
      // ↓ Mask 不认识的字段
      some_custom_field: { nested: { deep: [1, 2, 3] } },
      another_extension: 'keep-me',
      extensions: {
        tavern_helper: { scripts: [{ name: 'regex', enabled: true }] },
        depth_prompt: { prompt: '注入深度', depth: 4 },
        mask: { chat_mode: 'story', rich_ui: true, reply_language: 'zh' },
      },
      character_book: {
        entries: [
          { keys: ['酒馆'], content: '听雨酒馆位于老城区巷尾。', insertion_order: 0, constant: false },
          { keys: ['雨夜'], content: '雨夜是本作的重要时间节点。', constant: true, extensions: { depth: 2 } },
        ],
      },
    },
  };

  // --- 导入 ---
  const card = importCardObject(original);
  assert.equal(card.name, '林晚棠');
  assert.equal(card.spec, 'v2');
  assert.equal(card.spec_version, '2.0');
  // 此前导入从不读取该字段，导致它恒为空，而 chat/context.js 一直在消费它
  assert.equal(card.post_history_instructions, '回复不要超过三句');
  assert.equal(card.creator_notes, '这是作者写的话');
  assert.equal(card.chat_mode, 'story');
  assert.equal(card.rich_ui, true);
  assert.equal(card.reply_language, 'zh');
  // character_book 应转换为世界书条目
  assert.equal(card.character_book.length, 2);
  assert.deepEqual(card.character_book[0].keys, ['酒馆']);
  assert.equal(card.character_book[1].constant, true);
  assert.equal(card.character_book[1].depth, 2);
  // 第三方 extensions 整体保留
  assert.ok(card.extensions.tavern_helper, '第三方 extensions 应保留');
  assert.ok(card.rawData, 'rawData 应留存原始卡片');

  // --- 落库 ---
  saveCharacter({
    ...card, tags: JSON.stringify(card.tags), spec: card.spec,
    alternate_greetings: JSON.stringify(card.alternate_greetings),
    raw_card: JSON.stringify(card.rawData), creator_notes: card.creator_notes,
  }, 'char-1');
  const row = getCharacter('char-1');
  assert.ok(row.raw_card, 'raw_card 应写入数据库');
  assert.equal(row.creator_notes, '这是作者写的话');

  // --- 导出（模拟 routes/cards.js 的调用方式）---
  const exported = exportCardObject({
    ...row, tags: JSON.parse(row.tags || '[]'), alternate_greetings: JSON.parse(row.alternate_greetings || '[]'),
  });

  assert.equal(exported.spec, 'chara_card_v2');
  const d = exported.data;
  // 未被编辑的字段应与原始完全一致
  assert.equal(d.name, '林晚棠');
  assert.equal(d.creator_notes, '这是作者写的话');
  assert.equal(d.post_history_instructions, '回复不要超过三句');
  assert.equal(d.character_version, '1.3');
  assert.deepEqual(d.alternate_greetings, ['晚上好。', '今天想喝点什么？']);
  // 未知字段完整往返
  assert.deepEqual(d.some_custom_field, { nested: { deep: [1, 2, 3] } });
  assert.equal(d.another_extension, 'keep-me');
  // 第三方 extensions 完整往返，且 mask 自己的字段也在
  assert.deepEqual(d.extensions.tavern_helper, { scripts: [{ name: 'regex', enabled: true }] });
  assert.equal(d.extensions.depth_prompt.prompt, '注入深度');
  assert.equal(d.extensions.mask.chat_mode, 'story');
  // character_book 原样保留
  assert.equal(d.character_book.entries.length, 2);
  assert.equal(d.character_book.entries[1].content, '雨夜是本作的重要时间节点。');

  // 迁移与连接由 db.js 单例管理，测试结束不手动关闭（与其他用例一致）。
  // Windows 上 SQLite 句柄可能还没释放，删目录会 EPERM，因此带重试并容忍失败。
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* 临时目录，忽略 */ }
});

test('V1 扁平卡片导入导出保持扁平结构且不丢字段', async () => {
  const { importCardObject, exportCardObject, detectSpec } = await import('../server/card.js');

  const v1 = {
    name: '老卡片',
    description: 'V1 描述',
    personality: '话少',
    scenario: '客栈',
    first_mes: '客官。',
    mes_example: '例句',
    chat: 'gpt-only',           // SillyTavern 侧字段
    create_date: '2024-01-01',
    unknown_v1_thing: 42,
  };

  assert.equal(detectSpec(v1), 'v1');
  const card = importCardObject(v1);
  assert.equal(card.name, '老卡片');
  assert.equal(card.spec, 'v1');

  const exported = exportCardObject({ ...card, tags: card.tags });
  // 不应强行套上 spec/data 包装
  assert.equal(exported.spec, undefined);
  assert.equal(exported.data, undefined);
  assert.equal(exported.name, '老卡片');
  assert.equal(exported.chat, 'gpt-only');
  assert.equal(exported.create_date, '2024-01-01');
  assert.equal(exported.unknown_v1_thing, 42);
});

test('V3 卡片识别为 v3 并保留 spec_version', async () => {
  const { importCardObject, exportCardObject, detectSpec } = await import('../server/card.js');
  const v3 = { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '未来卡', future_field: 'v3-only' } };
  assert.equal(detectSpec(v3), 'v3');
  const card = importCardObject(v3);
  assert.equal(card.spec, 'v3');
  assert.equal(card.spec_version, '3.0');
  const exported = exportCardObject({ ...card, tags: card.tags });
  assert.equal(exported.spec, 'chara_card_v3');
  assert.equal(exported.data.future_field, 'v3-only');
});

test('无 spec 时按 V2 独有字段判定版本', async () => {
  const { detectSpec } = await import('../server/card.js');
  // first_mes / mes_example 在 V1 中就存在，不能作为 V2 判据
  assert.equal(detectSpec({ name: 'x', first_mes: 'hi', mes_example: 'e' }), 'v1');
  assert.equal(detectSpec({ name: 'x', description: 'd' }), 'v1');
  // V2 独有字段
  assert.equal(detectSpec({ name: 'x', alternate_greetings: [] }), 'v2');
  assert.equal(detectSpec({ name: 'x', character_book: {} }), 'v2');
  assert.equal(detectSpec({ name: 'x', system_prompt: 'p' }), 'v2');
  // 显式 spec 优先
  assert.equal(detectSpec({ spec: 'chara_card_v3', data: { name: 'x' } }), 'v3');
});

test('PNG 重复写入同名字段不会堆叠块', async () => {
  const { makeBlankPng, writePngMetadata, readPngMetadata } = await import('../server/png.js');
  let buf = makeBlankPng();
  buf = writePngMetadata(buf, 'chara', 'AAA');
  buf = writePngMetadata(buf, 'chara', 'BBB');
  buf = writePngMetadata(buf, 'chara', 'CCC');
  // 只应存在一个 chara 块，且值是最后一次写入的
  const count = (() => {
    let n = 0, off = 8;
    while (off + 8 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('latin1', off + 4, off + 8);
      if (type === 'tEXt') {
        const sep = buf.indexOf(0, off + 8);
        if (buf.toString('latin1', off + 8, sep) === 'chara') n++;
      }
      off += 12 + len;
      if (type === 'IEND') break;
    }
    return n;
  })();
  assert.equal(count, 1, `应只有 1 个 chara 块，实际 ${count}`);
  assert.equal(readPngMetadata(buf).chara, 'CCC');
});
