// 角色卡导出为 Markdown / 纯文本，方便人读与二次编辑
// 兼容本项目的 parseCardText()：导出的 .md 可以再导入回来。

function val(char, key) {
  const v = char[key];
  return v == null ? '' : String(v);
}

function tagsOf(char) {
  if (Array.isArray(char.tags)) return char.tags;
  try { return JSON.parse(char.tags || '[]'); } catch { return []; }
}

export function cardToMarkdown(char) {
  const tags = tagsOf(char);
  const lines = [];
  lines.push('---');
  lines.push(`name: ${JSON.stringify(val(char, 'name'))}`);
  if (val(char, 'creator')) lines.push(`creator: ${JSON.stringify(val(char, 'creator'))}`);
  if (tags.length) lines.push(`tags: ${JSON.stringify(tags)}`);
  lines.push('---');
  lines.push('');
  lines.push(`# ${val(char, 'name')}`);
  lines.push('');
  if (val(char, 'description')) lines.push('## 描述', '', val(char, 'description'), '');
  if (val(char, 'personality')) lines.push('## 性格', '', val(char, 'personality'), '');
  if (val(char, 'scenario')) lines.push('## 场景', '', val(char, 'scenario'), '');
  if (val(char, 'first_mes')) lines.push('## 开场白', '', val(char, 'first_mes'), '');
  const greetings = (() => {
    if (Array.isArray(char.alternate_greetings)) return char.alternate_greetings;
    try { return JSON.parse(char.alternate_greetings || '[]'); } catch { return []; }
  })();
  if (greetings.length) {
    lines.push('## 备用开场白', '');
    greetings.forEach((g, i) => lines.push(`### ${i + 1}`, '', g, ''));
  }
  if (val(char, 'mes_example')) lines.push('## 示例对话', '', '```', val(char, 'mes_example'), '```', '');
  if (val(char, 'system_prompt')) lines.push('## System Prompt', '', val(char, 'system_prompt'), '');
  if (val(char, 'post_history_instructions')) lines.push('## Post History Instructions', '', val(char, 'post_history_instructions'), '');
  if (val(char, 'creator_notes')) lines.push('## 作者说明', '', val(char, 'creator_notes'), '');
  if (tags.length) lines.push('## 标签', '', tags.map((t) => `#${t}`).join(' '), '');
  return lines.join('\n');
}

export function cardToPlainText(char) {
  const tags = tagsOf(char);
  const parts = [];
  parts.push(`【角色卡】${val(char, 'name')}`);
  if (val(char, 'description')) parts.push(`\n【描述】\n${val(char, 'description')}`);
  if (val(char, 'personality')) parts.push(`\n【性格】\n${val(char, 'personality')}`);
  if (val(char, 'scenario')) parts.push(`\n【场景】\n${val(char, 'scenario')}`);
  if (val(char, 'first_mes')) parts.push(`\n【开场白】\n${val(char, 'first_mes')}`);
  if (val(char, 'mes_example')) parts.push(`\n【示例对话】\n${val(char, 'mes_example')}`);
  if (val(char, 'system_prompt')) parts.push(`\n【系统提示】\n${val(char, 'system_prompt')}`);
  if (val(char, 'post_history_instructions')) parts.push(`\n【历史后指令】\n${val(char, 'post_history_instructions')}`);
  if (val(char, 'creator_notes')) parts.push(`\n【作者说明】\n${val(char, 'creator_notes')}`);
  if (tags.length) parts.push(`\n【标签】${tags.map((t) => `#${t}`).join(' ')}`);
  return parts.join('\n');
}
