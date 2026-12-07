// 顺序迁移：新库直接创建完整 schema；旧库只补缺列，保留所有历史数据。
const migrations = [
  {
    version: 1, name: 'baseline', run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS characters (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, display_name TEXT, avatar TEXT,
          description TEXT, personality TEXT, scenario TEXT, first_mes TEXT,
          mes_example TEXT, creator TEXT, tags TEXT, spec TEXT,
          talkativeness REAL DEFAULT 0.5, nsfw INTEGER DEFAULT 0,
          minor INTEGER DEFAULT 0, voice TEXT, background TEXT,
          chat_mode TEXT DEFAULT 'bubble', rich_ui INTEGER DEFAULT 0, reply_language TEXT DEFAULT 'auto',
          system_prompt TEXT, post_history_instructions TEXT, alternate_greetings TEXT, expression_images TEXT,
          created_at INTEGER, updated_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY, character_id TEXT NOT NULL, title TEXT, summary TEXT,
          message_count INTEGER DEFAULT 0, created_at INTEGER, updated_at INTEGER,
          FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS messages (
          id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, character_id TEXT NOT NULL,
          role TEXT NOT NULL, content TEXT, created_at INTEGER, meta TEXT,
          type TEXT DEFAULT 'text',
          FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS memories (
          id INTEGER PRIMARY KEY AUTOINCREMENT, character_id TEXT NOT NULL, type TEXT,
          content TEXT NOT NULL, importance REAL DEFAULT 0.5, keywords TEXT,
          embedding BLOB, pinned INTEGER DEFAULT 0, source TEXT, created_at INTEGER,
          FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
          content, keywords, content='memories', content_rowid='id', tokenize='unicode61'
        );
        CREATE TABLE IF NOT EXISTS lorebook (
          id INTEGER PRIMARY KEY AUTOINCREMENT, character_id TEXT NOT NULL, keys TEXT,
          content TEXT NOT NULL, enabled INTEGER DEFAULT 1, case_sensitive INTEGER DEFAULT 0,
          order_idx INTEGER DEFAULT 0, depth INTEGER DEFAULT 3, created_at INTEGER,
          FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS image_gens (
          id TEXT PRIMARY KEY, character_id TEXT NOT NULL, conversation_id TEXT,
          message_id TEXT, prompt TEXT, negative_prompt TEXT, provider TEXT, model TEXT,
          size TEXT, nsfw INTEGER DEFAULT 0, file TEXT, status TEXT DEFAULT 'done',
          error TEXT, created_at INTEGER,
          FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS voices (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, character_id TEXT, uri TEXT, file TEXT,
          provider TEXT DEFAULT 'siliconflow', created_at INTEGER
        );
      `);
      const columns = (table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name));
      for (const [table, fields] of Object.entries({
        characters: {
          display_name: 'TEXT', avatar: 'TEXT', description: 'TEXT', personality: 'TEXT', scenario: 'TEXT',
          first_mes: 'TEXT', mes_example: 'TEXT', creator: 'TEXT', tags: 'TEXT', spec: 'TEXT',
          talkativeness: 'REAL DEFAULT 0.5', nsfw: 'INTEGER DEFAULT 0', minor: 'INTEGER DEFAULT 0',
          voice: 'TEXT', created_at: 'INTEGER', updated_at: 'INTEGER',
          background: 'TEXT', chat_mode: "TEXT DEFAULT 'bubble'", rich_ui: 'INTEGER DEFAULT 0', reply_language: "TEXT DEFAULT 'auto'",
          system_prompt: 'TEXT', post_history_instructions: 'TEXT', alternate_greetings: 'TEXT', expression_images: 'TEXT',
        },
        messages: { type: "TEXT DEFAULT 'text'", meta: 'TEXT', created_at: 'INTEGER' },
        memories: {
          type: 'TEXT', importance: 'REAL DEFAULT 0.5', keywords: 'TEXT', embedding: 'BLOB',
          pinned: 'INTEGER DEFAULT 0', source: 'TEXT', created_at: 'INTEGER',
        },
      })) {
        const existing = columns(table);
        for (const [field, definition] of Object.entries(fields)) {
          if (!existing.has(field)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${field} ${definition}`);
        }
      }
      // 旧版一次性数据修正：保留用户曾修改过的标记。
      const applied = db.prepare("SELECT value FROM settings WHERE key='minor_migrated'").get();
      if (!applied) {
        db.exec("UPDATE characters SET minor=1 WHERE (name='林月' OR description LIKE '%高二%' OR description LIKE '%未成年%')");
        db.prepare("INSERT INTO settings(key,value) VALUES('minor_migrated','true')").run();
      }
    },
  },
  {
    version: 2, name: 'memory-fts-triggers', run(db) {
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
          INSERT INTO memories_fts(rowid,content,keywords) VALUES(new.id,new.content,new.keywords);
        END;
        CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
          INSERT INTO memories_fts(memories_fts,rowid,content,keywords)
          VALUES('delete',old.id,old.content,old.keywords);
        END;
        CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE OF content,keywords ON memories BEGIN
          INSERT INTO memories_fts(memories_fts,rowid,content,keywords)
          VALUES('delete',old.id,old.content,old.keywords);
          INSERT INTO memories_fts(rowid,content,keywords) VALUES(new.id,new.content,new.keywords);
        END;
      `);
      db.prepare("INSERT INTO memories_fts(memories_fts) VALUES('rebuild')").run();
    },
  },
  {
    version: 3, name: 'query-indexes', run(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS messages_by_conversation ON messages(conversation_id,created_at);
        CREATE INDEX IF NOT EXISTS messages_by_character ON messages(character_id,created_at);
        CREATE INDEX IF NOT EXISTS conversations_by_character ON conversations(character_id,updated_at);
        CREATE INDEX IF NOT EXISTS memories_by_character ON memories(character_id,pinned);
        CREATE INDEX IF NOT EXISTS lorebook_by_character ON lorebook(character_id,order_idx);
      `);
    },
  },
  {
    version: 4, name: 'character-presentation', run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      const fields = {
        background: 'TEXT', chat_mode: "TEXT DEFAULT 'bubble'", rich_ui: 'INTEGER DEFAULT 0',
        system_prompt: 'TEXT', post_history_instructions: 'TEXT', alternate_greetings: 'TEXT', expression_images: 'TEXT',
      };
      for (const [field, definition] of Object.entries(fields)) {
        if (!columns.has(field)) db.exec(`ALTER TABLE characters ADD COLUMN ${field} ${definition}`);
      }
    },
  },
  {
    version: 5, name: 'character-language', run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      if (!columns.has('reply_language')) db.exec("ALTER TABLE characters ADD COLUMN reply_language TEXT DEFAULT 'auto'");
    },
  },
  {
    version: 6, name: 'character-expressions', run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      if (!columns.has('expression_images')) db.exec('ALTER TABLE characters ADD COLUMN expression_images TEXT');
    },
  },
  {
    // 原始角色卡留存：raw_card 存放导入时的完整原始 JSON。
    // 用途：未知字段往返（导出不被 Mask 丢弃）、AI 增量修改的基线、Raw JSON 编辑器。
    version: 7, name: 'character-raw-card', run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      const fields = { raw_card: 'TEXT', creator_notes: 'TEXT' };
      for (const [field, definition] of Object.entries(fields)) {
        if (!columns.has(field)) db.exec(`ALTER TABLE characters ADD COLUMN ${field} ${definition}`);
      }
    },
  },
  {
    // 成人向设定：来自卡片的 adult / extensions.adult / extensions.sexual_content。
    // 单独存一列，使其可编辑、能注入提示词，而不是只躺在 rawData 里不生效。
    version: 8, name: 'character-adult', run(db) {
      const columns = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      if (!columns.has('adult')) db.exec('ALTER TABLE characters ADD COLUMN adult TEXT');
    },
  },
  {
    // 世界书补齐 SillyTavern 语义 + 角色级采样参数 + 会话开场白选择
    version: 9, name: 'lorebook-and-params', run(db) {
      const loreCols = new Set(db.prepare('PRAGMA table_info(lorebook)').all().map((row) => row.name));
      const loreFields = {
        constant: 'INTEGER DEFAULT 0',        // 常驻条目：不看关键词，始终注入
        position: "TEXT DEFAULT 'before_char'", // before_char / after_char
        role: "TEXT DEFAULT 'system'",
        secondary_keys: 'TEXT',               // 次级关键词（JSON 数组）
        scan_depth: 'INTEGER DEFAULT 4',
        probability: 'INTEGER DEFAULT 100',
      };
      for (const [field, definition] of Object.entries(loreFields)) {
        if (!loreCols.has(field)) db.exec(`ALTER TABLE lorebook ADD COLUMN ${field} ${definition}`);
      }
      const charCols = new Set(db.prepare('PRAGMA table_info(characters)').all().map((row) => row.name));
      // 角色级采样参数：{ temperature, maxTokens, topP, presencePenalty, frequencyPenalty, stop[] }
      if (!charCols.has('params')) db.exec('ALTER TABLE characters ADD COLUMN params TEXT');
      const convCols = new Set(db.prepare('PRAGMA table_info(conversations)').all().map((row) => row.name));
      // 备用开场白：0 = first_mes，1..n = alternate_greetings
      if (!convCols.has('greeting_idx')) db.exec('ALTER TABLE conversations ADD COLUMN greeting_idx INTEGER DEFAULT 0');
      // 消息级别的生成元信息（被截断 / 被判拒答 / 被编辑）
      const msgCols = new Set(db.prepare('PRAGMA table_info(messages)').all().map((row) => row.name));
      if (!msgCols.has('edited_at')) db.exec('ALTER TABLE messages ADD COLUMN edited_at INTEGER');
    },
  },
  {
    // 中文关键词检索：unicode61 会把一整句中文当成单个 token，
    // 查询「咖啡」永远命中不了「用户喜欢喝黑咖啡」。改用 trigram 分词。
    version: 10, name: 'memory-fts-trigram', run(db) {
      db.exec(`
        DROP TRIGGER IF EXISTS memories_ai;
        DROP TRIGGER IF EXISTS memories_ad;
        DROP TRIGGER IF EXISTS memories_au;
        DROP TABLE IF EXISTS memories_fts;
      `);
      db.exec(`
        CREATE VIRTUAL TABLE memories_fts USING fts5(
          content, keywords, content='memories', content_rowid='id', tokenize='trigram'
        );
        CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
          INSERT INTO memories_fts(rowid,content,keywords) VALUES(new.id,new.content,new.keywords);
        END;
        CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
          INSERT INTO memories_fts(memories_fts,rowid,content,keywords)
          VALUES('delete',old.id,old.content,old.keywords);
        END;
        CREATE TRIGGER memories_au AFTER UPDATE OF content,keywords ON memories BEGIN
          INSERT INTO memories_fts(memories_fts,rowid,content,keywords)
          VALUES('delete',old.id,old.content,old.keywords);
          INSERT INTO memories_fts(rowid,content,keywords) VALUES(new.id,new.content,new.keywords);
        END;
      `);
      db.prepare("INSERT INTO memories_fts(memories_fts) VALUES('rebuild')").run();
    },
  },
  {
    // 消息版本栈（swipe）：同一父节点下可以有多条候选回复，只有 is_active=1 生效。
    // 以前「重新生成」是直接 DELETE 旧回复，切不回去；现在改成保留 + 切换。
    version: 11, name: 'message-versions', run(db) {
      const cols = new Set(db.prepare('PRAGMA table_info(messages)').all().map((row) => row.name));
      if (!cols.has('parent_id')) db.exec('ALTER TABLE messages ADD COLUMN parent_id TEXT');
      if (!cols.has('sibling_idx')) db.exec('ALTER TABLE messages ADD COLUMN sibling_idx INTEGER DEFAULT 0');
      if (!cols.has('is_active')) db.exec('ALTER TABLE messages ADD COLUMN is_active INTEGER DEFAULT 1');
      db.exec(`
        CREATE INDEX IF NOT EXISTS messages_by_parent ON messages(conversation_id,parent_id,is_active);
        CREATE INDEX IF NOT EXISTS messages_active ON messages(conversation_id,is_active,created_at);
      `);
    },
  },
  {
    // 用户人设（Persona）：提示词里终于知道「我是谁」。
    // 之前只有全局昵称+头像，且从不进上下文，角色只能靠对话自己猜。
    version: 12, name: 'personas', run(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS personas (
          id TEXT PRIMARY KEY, name TEXT, description TEXT, pronouns TEXT,
          avatar TEXT, is_default INTEGER DEFAULT 0, created_at INTEGER
        );
      `);
      const cols = new Set(db.prepare('PRAGMA table_info(conversations)').all().map((row) => row.name));
      if (!cols.has('persona_id')) db.exec('ALTER TABLE conversations ADD COLUMN persona_id TEXT');
    },
  },
];

export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL
  )`);
  const installed = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version));
  for (const migration of migrations) {
    if (installed.has(migration.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      migration.run(db);
      db.prepare('INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)')
        .run(migration.version, migration.name, Date.now());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`数据库迁移 ${migration.version} (${migration.name}) 失败: ${error.message}`, { cause: error });
    }
  }
}
