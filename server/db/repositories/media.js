import db, { transaction } from '../../db.js';
import { insertMessage, syncConversation } from './conversations.js';

// 先落一条 running 记录，成功再补 file/status；失败写 error。
// 以前失败完全不留痕，用户看不到「为什么没出来」，也没法复用上次的 prompt。
export function startImageGeneration({ id, characterId, conversationId, prompt, negativePrompt, provider, model, size, nsfw }) {
  db.prepare(`INSERT INTO image_gens(id,character_id,conversation_id,message_id,prompt,negative_prompt,provider,model,size,nsfw,file,status,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(id, characterId, conversationId || null, null, prompt, negativePrompt || null, provider, model, size || null, nsfw ? 1 : 0, null, 'running', Date.now());
  return id;
}

export function failImageGeneration(id, error) {
  db.prepare('UPDATE image_gens SET status=?, error=?, created_at=? WHERE id=?')
    .run('failed', String(error || '').slice(0, 500), Date.now(), id);
}

export function finishImageGeneration({ id, characterId, conversationId, messageId, file, caption, size, nsfw }) {
  return transaction(() => {
    db.prepare('UPDATE image_gens SET file=?, status=?, message_id=?, size=COALESCE(?,size) WHERE id=?')
      .run(file, 'done', conversationId ? messageId : null, size || null, id);
    if (!conversationId) return null;
    const message = insertMessage(conversationId, {
      id: messageId, characterId, role: 'assistant', content: caption || '[图片]', type: 'image',
      meta: { file, mime: 'image/png', caption: caption || '生成图片', nsfw: nsfw ? 1 : 0 },
    });
    syncConversation(conversationId);
    return message;
  });
}

export function deleteImageGeneration(characterId, id) {
  return db.prepare('DELETE FROM image_gens WHERE id=? AND character_id=?').run(id, characterId).changes > 0;
}

export const listImageGenerations = (characterId, limit = 200) =>
  db.prepare('SELECT * FROM image_gens WHERE character_id=? ORDER BY created_at DESC LIMIT ?').all(characterId, limit);

export const listVoices = () => db.prepare('SELECT id,name,uri FROM voices ORDER BY created_at DESC').all();
export function saveVoice(id, name, uri) {
  db.prepare('INSERT INTO voices(id,name,uri,created_at) VALUES(?,?,?,?)').run(id, name, uri, Date.now());
  return { id, name, uri };
}
