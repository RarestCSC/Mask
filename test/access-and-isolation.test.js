import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('配对、设置脱敏和角色数据隔离', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-access-test-'));
  process.env.MASK_DATA_DIR = dir;
  process.env.MASK_ACCESS_TOKEN = 'integration-test-token';
  process.env.FRONTEND_DEV = '1';
  process.env.ELECTRON_NO_LISTEN = '1';
  // 本用例断言「空数据库 + 无凭据」时的脱敏行为，必须屏蔽宿主机环境里可能存在的
  // 凭据环境变量，否则 CI/开发机上恰好配了 Key 时 configuredKeys 会变成 true 而误报失败。
  process.env.DEEPSEEK_API_KEY = '';
  process.env.SILICONFLOW_API_KEY = '';
  const [{ default: app }, { default: db }, { matchLorebook }, { retrieveMemories }] = await Promise.all([
    import('../server/index.js'), import('../server/db.js'), import('../server/chat/context.js'), import('../server/memoryEngine.js'),
  ]);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const remote = { 'x-mask-client-ip': '192.168.1.88' };
  let cookie = '';
  const request = (endpoint, { method = 'GET', body, headers = {} } = {}) => fetch(base + endpoint, {
    method, headers: { ...remote, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual',
  });

  try {
    assert.equal((await request('/api/settings')).status, 401);
    assert.equal((await request('/pair?token=invalid')).status, 403);
    const pair = await request('/pair?token=integration-test-token');
    assert.equal(pair.status, 302);
    assert.match(pair.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    cookie = pair.headers.get('set-cookie').split(';')[0];

    let config = await (await request('/api/settings')).json();
    assert.equal(config.apiKey, '');
    assert.equal(config.configuredKeys.apiKey, false);
    const saved = await request('/api/settings', { method: 'POST', body: { apiKey: 'example-secret' } });
    assert.equal((await saved.json()).configuredKeys.apiKey, true);
    config = await (await request('/api/settings')).json();
    assert.equal(config.apiKey, '');
    await request('/api/settings', { method: 'POST', body: { apiKey: '', model: 'updated-model' } });
    assert.equal((await (await request('/api/settings')).json()).configuredKeys.apiKey, true);
    assert.equal((await request('/api/settings', {
      method: 'POST', body: { model: 'cross-site' }, headers: { origin: 'https://untrusted.example' },
    })).status, 403);
    // 后面的记忆检索不应调用真实的外部 Embedding 服务。
    await request('/api/settings', { method: 'POST', body: { apiKey: null } });

    const create = await request('/api/characters', { method: 'POST', body: { name: '角色甲', tags: '测试' } });
    assert.equal(create.status, 201);
    const first = (await create.json()).id;
    assert.equal((await (await request(`/api/characters/${first}`)).json()).name, '角色甲');
    const imageForm = new FormData();
    imageForm.append('name', '角色甲改');
    imageForm.append('chat_mode', 'novel');
    imageForm.append('rich_ui', 'true');
    imageForm.append('reply_language', 'zh');
    imageForm.append('background', new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: 'image/png' }), 'scene.png');
    const updated = await fetch(`${base}/api/characters/${first}`, { method: 'PUT', headers: { ...remote, cookie }, body: imageForm });
    assert.equal(updated.status, 200);
    const updatedCharacter = await updated.json();
    assert.equal(updatedCharacter.name, '角色甲改');
    assert.equal(updatedCharacter.chat_mode, 'novel');
    assert.equal(updatedCharacter.rich_ui, true);
    assert.equal(updatedCharacter.reply_language, 'zh');
    assert.equal((await request(`/api/background/${updatedCharacter.background}`)).status, 200);
    const expressionForm = new FormData();
    expressionForm.append('expression', 'joy');
    expressionForm.append('image', new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: 'image/png' }), 'joy.png');
    const expressionResponse = await fetch(`${base}/api/characters/${first}/expressions`, { method: 'POST', headers: { ...remote, cookie }, body: expressionForm });
    assert.equal(expressionResponse.status, 201);
    const expressionFile = (await expressionResponse.json()).file;
    assert.equal((await request(`/api/expression/${expressionFile}`)).status, 200);
    assert.equal((await (await request(`/api/characters/${first}`)).json()).expression_images.joy, expressionFile);
    assert.equal((await (await request('/api/characters')).json()).length, 1);
    const second = crypto.randomUUID();
    db.prepare('INSERT INTO characters(id,name) VALUES(?,?)').run(second, second);
    assert.equal((await request('/api/conversations/chat', { method: 'POST', body: { character_id: first } })).status, 400);
    const conversation = await (await request('/api/conversations', { method: 'POST', body: { character_id: first } })).json();
    assert.equal((await request('/api/conversations/chat', {
      method: 'POST', body: { character_id: second, conversation_id: conversation.id, message: '你好' },
    })).status, 400);

    const addedLore = await request(`/api/lorebook/${first}`, { method: 'POST', body: { keys: ['Wizard'], content: '命中', case_sensitive: true } });
    assert.equal(addedLore.status, 201);
    const loreId = (await addedLore.json()).id;
    assert.deepEqual(matchLorebook(first, 'wizard'), []);
    assert.deepEqual(matchLorebook(first, 'Wizard'), ['命中']);
    assert.equal((await (await request(`/api/lorebook/${first}/${loreId}`, { method: 'PUT', body: { content: '已更新' } })).json()).content, '已更新');
    const addedMemory = await request(`/api/memories/${first}`, { method: 'POST', body: { content: '月光', keywords: ['月光'] } });
    assert.equal(addedMemory.status, 201);
    const memoryId = (await addedMemory.json()).id;
    assert.deepEqual(await retrieveMemories(second, '月光'), []);
    assert.deepEqual(await retrieveMemories(first, '月光'), ['月光']);
    assert.equal((await request(`/api/memories/${second}/${memoryId}/pin`, { method: 'POST', body: { pinned: true } })).status, 404);
    assert.equal((await request(`/api/memories/${second}/${memoryId}`, { method: 'DELETE' })).status, 404);
    assert.equal((await request(`/api/memories/${first}/${memoryId}/pin`, { method: 'POST', body: { pinned: true } })).status, 200);
    assert.equal((await (await request(`/api/memories/${first}`)).json())[0].pinned, 1);
    assert.equal((await request(`/api/memories/${first}/${memoryId}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(await retrieveMemories(first, '月光'), []);

    // 重新生成不会重复写入用户消息；同毫秒的多段回复也应一起替换。
    const now = Date.now();
    for (const [role, content] of [['user', '原问题'], ['assistant', '旧回复一'], ['assistant', '旧回复二']]) {
      db.prepare('INSERT INTO messages(id,conversation_id,character_id,role,content,created_at) VALUES(?,?,?,?,?,?)')
        .run(crypto.randomUUID(), conversation.id, first, role, content, now);
    }
    await request('/api/settings', { method: 'POST', body: { apiKey: 'example-secret' } });
    const originalFetch = globalThis.fetch;
    let failStream = true;
    globalThis.fetch = (url, options) => {
      if (String(url).startsWith('https://api.deepseek.com/')) {
        if (String(url).endsWith('/embeddings')) return Promise.resolve(new Response('unavailable', { status: 503 }));
        if (JSON.parse(options.body).stream) {
          if (failStream) return Promise.resolve(new Response('failed', { status: 503 }));
          return Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"新回复"}}]}\n\ndata: [DONE]\n\n', {
            headers: { 'Content-Type': 'text/event-stream' },
          }));
        }
        return Promise.resolve(Response.json({ choices: [{ message: { content: '[]' } }] }));
      }
      return originalFetch(url, options);
    };
    try {
      failStream = false;
      // 客户端发文字时的真实报文：images / voice 都是 null，后端必须归一化成空数组。
      const fresh = await request('/api/conversations/chat', {
        method: 'POST', body: { character_id: second, message: '第一次聊天', images: null, voice: null },
      });
      assert.equal(fresh.status, 200);
      const events = (await fresh.text()).split('\n\n').filter(Boolean).map((line) => JSON.parse(line.slice(6)));
      const freshId = events.find((event) => event.type === 'conv')?.id;
      assert.ok(freshId);
      assert.ok(events.some((event) => event.type === 'done'));
      const freshMessages = (await (await request(`/api/conversations/${freshId}/messages`)).json());
      assert.deepEqual(freshMessages.map((m) => m.content), ['第一次聊天', '新回复']);
      assert.equal(db.prepare('SELECT message_count FROM conversations WHERE id=?').get(freshId).message_count, 2);
      const longText = '一段完整的话，不应该因为长度超过五十个字就被拆开。'.repeat(4);
      const longResponse = await request('/api/conversations/chat', {
        method: 'POST', body: { character_id: second, conversation_id: freshId, message: longText },
      });
      assert.match(await longResponse.text(), /"type":"done"/);
      assert.equal((await (await request(`/api/conversations/${freshId}/messages`)).json()).filter((m) => m.role === 'user').at(-1).content, longText);
      assert.equal((await request(`/api/conversations/clear/${second}`, { method: 'DELETE', headers: { origin: base } })).status, 200);
      assert.deepEqual(await (await request(`/api/conversations?characterId=${second}`)).json(), []);
      failStream = true;
      const failed = await request('/api/conversations/chat', {
        method: 'POST', body: { character_id: first, conversation_id: conversation.id, regenerate: true },
      });
      assert.match(await failed.text(), /"type":"error"/);
      assert.deepEqual(db.prepare('SELECT content FROM messages WHERE conversation_id=? AND is_active=1 ORDER BY created_at,rowid').all(conversation.id)
        .map((m) => m.content), ['原问题', '旧回复一', '旧回复二']);
      failStream = false;
      const result = await request('/api/conversations/chat', {
        method: 'POST', body: { character_id: first, conversation_id: conversation.id, regenerate: true, message: '' },
      });
      assert.equal(result.status, 200);
      assert.match(await result.text(), /"type":"done"/);
      const messages = db.prepare('SELECT role,content FROM messages WHERE conversation_id=? AND is_active=1 ORDER BY created_at ASC,rowid ASC').all(conversation.id);
      assert.deepEqual(messages.map((m) => m.content), ['原问题', '新回复']);
      assert.equal(db.prepare('SELECT message_count FROM conversations WHERE id=?').get(conversation.id).message_count, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
    const msgId = db.prepare('SELECT id FROM messages WHERE conversation_id=? AND role=?').get(conversation.id, 'user').id;
    assert.equal((await request(`/api/conversations/${conversation.id}/messages/${msgId}`, { method: 'DELETE' })).status, 200);
    assert.equal((await (await request(`/api/conversations/${conversation.id}/messages`)).json()).length, 1);
    assert.equal((await request(`/api/conversations/${conversation.id}`, { method: 'DELETE' })).status, 200);
    assert.equal((await request(`/api/lorebook/${second}/${loreId}`, { method: 'DELETE' })).status, 404);
    assert.equal((await request(`/api/lorebook/${first}/${loreId}`, { method: 'DELETE' })).status, 200);
    const imageConversation = await (await request('/api/conversations', { method: 'POST', body: { character_id: first } })).json();
    await request('/api/settings', { method: 'POST', body: { sfApiKey: 'example-image-key' } });
    const imageFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (String(url).startsWith('https://api.deepseek.com/')) {
        return Promise.resolve(Response.json({ choices: [{ message: { content: 'portrait at sunset' } }] }));
      }
      if (String(url).endsWith('/images/generations')) {
        return Promise.resolve(Response.json({ images: [{ url: 'https://example.test/generated.png' }] }));
      }
      if (String(url) === 'https://example.test/generated.png') return Promise.resolve(new Response(new Uint8Array([137, 80, 78, 71])));
      return imageFetch(url, options);
    };
    try {
      const imageResponse = await request('/api/images/generate', {
        method: 'POST', body: { character_id: first, conversation_id: imageConversation.id, prompt: '落日' },
      });
      assert.equal(imageResponse.status, 200);
      const generated = await imageResponse.json();
      assert.equal(generated.message.type, 'image');
      assert.equal((await (await request(`/api/images/list/${first}`)).json()).length, 1);
      assert.equal((await (await request(`/api/conversations/${imageConversation.id}/messages`)).json()).length, 1);
      assert.equal(db.prepare('SELECT message_count FROM conversations WHERE id=?').get(imageConversation.id).message_count, 1);
    } finally { globalThis.fetch = imageFetch; }
    const cascadeMemory = await request(`/api/memories/${first}`, { method: 'POST', body: { content: '级联删除检查' } });
    assert.equal(cascadeMemory.status, 201);
    assert.equal((await request(`/api/characters/${first}`, { method: 'DELETE' })).status, 200);
    assert.equal((await request(`/api/background/${updatedCharacter.background}`)).status, 404);
    assert.equal((await request(`/api/expression/${expressionFile}`)).status, 404);
    assert.deepEqual(await retrieveMemories(first, '级联删除检查'), []);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM memories_fts').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM image_gens WHERE character_id=?').get(first).n, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
