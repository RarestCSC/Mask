import db, { transaction } from '../../db.js';
import { insertMessage, syncConversation } from './conversations.js';

export function saveImageGeneration({ id, characterId, conversationId, messageId, prompt, negativePrompt, provider, model, size, nsfw, file, caption }) {
  return transaction(() => {
    db.prepare(`INSERT INTO image_gens(id,character_id,conversation_id,message_id,prompt,negative_prompt,provider,model,size,nsfw,file,status,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, characterId, conversationId || null, conversationId ? messageId : null,
        prompt, negativePrompt, provider, model, size, nsfw ? 1 : 0, file, 'done', Date.now());
    if (!conversationId) return null;
    const message = insertMessage(conversationId, {
      id: messageId, characterId, role: 'assistant', content: caption || '[图片]', type: 'image',
      meta: { file, mime: 'image/png', caption: caption || '生成图片', provider, nsfw: nsfw ? 1 : 0 },
    });
    syncConversation(conversationId);
    return message;
  });
}

export const listImageGenerations = (characterId) => db.prepare('SELECT * FROM image_gens WHERE character_id=? ORDER BY created_at DESC').all(characterId);

export const listVoices = () => db.prepare('SELECT id,name,uri FROM voices ORDER BY created_at DESC').all();
export function saveVoice(id, name, uri) {
  db.prepare('INSERT INTO voices(id,name,uri,created_at) VALUES(?,?,?,?)').run(id, name, uri, Date.now());
  return { id, name, uri };
}
