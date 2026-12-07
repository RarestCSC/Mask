// 聊天编辑 / 从指定消息重生成 / 摘要不删历史
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('编辑消息、从指定消息重生成、摘要不丢历史', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mask-edit-test-'));
  process.env.MASK_DATA_DIR = dir;
  process.env.MASK_ACCESS_TOKEN = 'edit-test-token';
  process.env.FRONTEND_DEV = '1';
  process.env.ELECTRON_NO_LISTEN = '1';
  process.env.DEEPSEEK_API_KEY = '';
  process.env.SILICONFLOW_API_KEY = '';

  const [{ default: app }, { default: db }] = await Promise.all([
    import('../server/index.js'), import('../server/db.js'),
  ]);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const remote = { 'x-mask-client-ip': '192.168.1.99' };
  let cookie = '';
  const request = (endpoint, { method = 'GET', body, headers = {} } = {}) => fetch(base + endpoint, {
    method, headers: { ...remote, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, redirect: 'manual',
  });

  const originalFetch = globalThis.fetch;
  let replySeq = 0;
  // 只拦截上游 LLM；本地 HTTP 请求继续走真实实现
  globalThis.fetch = (url, options) => {
    const href = String(url);
    if (!/deepseek|openai|siliconflow|generativelanguage|stablediffusion/.test(href)) return originalFetch(url, options);
    let body = {};
    try { body = options?.body ? JSON.parse(options.body) : {}; } catch { body = {}; }
    if (body.stream) {
      replySeq += 1;
      const text = `回复${replySeq}`;
      return Promise.resolve(new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' },
      }));
    }
    // 摘要 / 记忆抽取等非流式调用
    return Promise.resolve(Response.json({ choices: [{ message: { content: '[]' } }] }));
  };

  try {
    const pair = await request('/pair?token=edit-test-token');
    cookie = pair.headers.get('set-cookie').split(';')[0];
    // 给一个假 Key：请求会被下面的 fetch mock 接住，不会真的发出去
    await request('/api/settings', { method: 'POST', body: { apiKey: 'test-key' } });
    // 关掉成人场景的「篇幅兜底」，否则 mock 的短回复会被自动续写，打乱断言
    await request('/api/settings', { method: 'POST', body: { adultStyle: { minChars: 0 } } });
    const character = await (await request('/api/characters', { method: 'POST', body: { name: '测试角色', nsfw: '1' } })).json();

    const first = await request('/api/conversations/chat', { method: 'POST', body: { character_id: character.id, message: '第一句' } });
    assert.equal(first.status, 200);
    const convId = (await first.text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6))).find((e) => e.type === 'conv').id;

    const second = await request('/api/conversations/chat', { method: 'POST', body: { character_id: character.id, conversation_id: convId, message: '第二句' } });
    assert.equal(second.status, 200);

    let messages = await (await request(`/api/conversations/${convId}/messages`)).json();
    assert.deepEqual(messages.map((m) => m.content), ['第一句', '回复1', '第二句', '回复2']);

    // 1) 编辑用户消息（不重发）
    const userMsg = messages.find((m) => m.content === '第二句');
    const edited = await request(`/api/conversations/${convId}/messages/${userMsg.id}`, { method: 'PATCH', body: { content: '第二句（改）' } });
    assert.equal(edited.status, 200);
    assert.equal((await edited.json()).content, '第二句（改）');
    messages = await (await request(`/api/conversations/${convId}/messages`)).json();
    assert.deepEqual(messages.map((m) => m.content), ['第一句', '回复1', '第二句（改）', '回复2']);

    // 2) 从第 1 条回复重新生成：只重写它，后面的对话全部作废
    const firstReply = messages.find((m) => m.content === '回复1');
    const regen = await request('/api/conversations/chat', {
      method: 'POST', body: { character_id: character.id, conversation_id: convId, regenerateFrom: firstReply.id },
    });
    assert.equal(regen.status, 200);
    assert.match(await regen.text(), /"type":"done"/);
    messages = await (await request(`/api/conversations/${convId}/messages`)).json();
    assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant']);
    assert.equal(messages[0].content, '第一句');
    assert.notEqual(messages[1].content, '回复1');

    // 3) 长会话：摘要之后历史必须还在（旧实现会物理删除 16 条以前的记录）
    for (let i = 0; i < 26; i++) {
      const r = await request('/api/conversations/chat', {
        method: 'POST', body: { character_id: character.id, conversation_id: convId, message: `第${i}条` },
      });
      assert.equal(r.status, 200);
    }
    messages = await (await request(`/api/conversations/${convId}/messages`)).json();
    assert.equal(messages.length, 2 + 26 * 2, '摘要不应删除任何消息');
    const conv = db.prepare('SELECT summary FROM conversations WHERE id=?').get(convId);
    assert.ok(conv, '会话仍存在');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM messages WHERE conversation_id=?').get(convId).n, messages.length);

    // 4) 部分更新不能清掉安全标记
    await request(`/api/characters/${character.id}`, { method: 'PUT', body: { description: '只改描述' } });
    const after = await (await request(`/api/characters/${character.id}`)).json();
    assert.equal(after.nsfw, true, '未提供的 nsfw 必须保持原值');
    assert.equal(after.description, '只改描述');

    // 5) 开场白接口能用
    const greet = await (await request(`/api/conversations/greetings/${character.id}`)).json();
    assert.ok(Array.isArray(greet));
  } finally {
    globalThis.fetch = originalFetch;
    server.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* Windows 上偶尔仍占用 */ }
  }
});
