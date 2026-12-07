// 数据备份与导出：把「角色卡导出」和「整库备份」分开
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH, DATA_DIR } from '../config.js';
import db from '../db.js';
import { listCharacters } from '../db/repositories/characters.js';
import { listLore } from '../db/repositories/lorebook.js';
import { listMemories } from '../db/repositories/memories.js';
import { listConversations, listMessages } from '../db/repositories/conversations.js';

const router = express.Router();

// 结构化导出：不含媒体文件，但含全部角色/世界书/记忆/会话/消息
router.get('/export.json', (req, res) => {
  const characters = listCharacters().map((row) => ({
    ...row,
    lore: listLore(row.id),
    memories: listMemories(row.id),
    conversations: listConversations(row.id).map((conv) => ({
      ...conv,
      messages: listMessages(conv.id),
    })),
  }));
  const payload = { exportedAt: new Date().toISOString(), version: 1, characters };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="mask-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(payload, null, 2));
});

// 整库下载：SQLite 单文件（含全部数据），先 checkpoint 保证 WAL 已合并
router.get('/db', (req, res) => {
  try { db.exec('PRAGMA wal_checkpoint(FULL)'); } catch { /* 忽略 */ }
  if (!fs.existsSync(DB_PATH)) return res.status(404).json({ error: '数据库尚未创建' });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="mask.db"`);
  fs.createReadStream(DB_PATH).pipe(res);
});

// 统计：给「关于」区块显示体积，也方便判断数据要不要清理
router.get('/stats', (req, res) => {
  const count = (sql) => { try { return db.prepare(sql).get().n; } catch { return 0; } };
  const dirSize = (dir) => {
    try {
      return fs.readdirSync(dir).reduce((sum, f) => {
        try { return sum + fs.statSync(path.join(dir, f)).size; } catch { return sum; }
      }, 0);
    } catch { return 0; }
  };
  res.json({
    characters: count('SELECT COUNT(*) n FROM characters'),
    conversations: count('SELECT COUNT(*) n FROM conversations'),
    messages: count('SELECT COUNT(*) n FROM messages'),
    memories: count('SELECT COUNT(*) n FROM memories'),
    lore: count('SELECT COUNT(*) n FROM lorebook'),
    dbBytes: fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0,
    mediaBytes: ['images', 'audio', 'avatars', 'backgrounds', 'expressions']
      .reduce((sum, d) => sum + dirSize(path.join(DATA_DIR, d)), 0),
  });
});

export default router;
