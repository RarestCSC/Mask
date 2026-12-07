// AI 创建角色卡：用户只需要用自然语言描述「我想要什么角色」
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Icon from '../components/Icons.jsx';

const EXAMPLES = [
  '一个现代都市里的年轻女酒馆老板。表面很冷静，实际上比较敏感。和用户从陌生人慢慢发展成亲密关系，故事主要发生在她经营的酒馆。',
  '高冷女上司。',
  '帮我做一个完整世界观，三个主要角色，还有人物关系和长期剧情。',
];

function Section({ title, children }) {
  if (!children) return null;
  return (
    <div className="field">
      <div className="section-title" style={{ fontSize: 15 }}>{title}</div>
      <div style={{ marginTop: 6, whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{children}</div>
    </div>
  );
}

export default function CardAI() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState('create'); // create | fromText
  const [description, setDescription] = useState('');
  const [text, setText] = useState('');
  const [complexity, setComplexity] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState(null);
  const [raw, setRaw] = useState(null);
  const [edit, setEdit] = useState('');
  const [createdId, setCreatedId] = useState(null);

  const run = async (fn, onOk) => {
    setBusy(true);
    try {
      const r = await fn();
      setCard(r.card);
      setRaw(r.raw);
      setEdit('');
      onOk?.();
    } catch (e) {
      toast(e.message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const generate = () => run(() => api.aiGenerate(description, complexity));
  const extract = () => run(() => api.aiExtract(text, ''));

  const applyEdit = () => run(() => api.aiModify({ card: raw, instruction: edit }));
  // 扩写/简化：后端 /card-ai/expand 一直存在，前端从来没接过
  const expand = (mode) => run(() => api.aiExpand({ card: raw, mode }));

  const instant = async () => {
    if (createdId) { navigate(`/chat/${createdId}`); return; }
    setBusy(true);
    try {
      const r = await api.aiInstant(raw);
      setCreatedId(r.id);
      toast(`已导入「${r.name}」`);
      navigate(`/chat/${r.id}`);
    } catch (e) {
      toast(e.message, 'err');
      setBusy(false);
    }
  };

  const openEditor = async () => {
    // 已经建过角色就直接进编辑器，避免同一张卡被建两遍
    if (createdId) { navigate(`/editor/${createdId}`); return; }
    setBusy(true);
    try {
      const r = await api.aiInstant(raw);
      setCreatedId(r.id);
      navigate(`/editor/${r.id}`);
    } catch (e) {
      toast(e.message, 'err');
      setBusy(false);
    }
  };

  return (
    <div className="chat-shell">
      <div className="topbar">
        <button className="btn btn-icon btn-ghost" onClick={() => navigate(-1)}><Icon name="back" size={22} /></button>
        <div className="topbar-title">AI 创建角色</div>
        <div className="topbar-spacer" />
      </div>

      <div className="page page-narrow" style={{ paddingTop: 12 }}>
        {!card ? (
          <>
            <div className="section-head" style={{ marginBottom: 10 }}>
              <button className={`btn btn-sm ${tab === 'create' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('create')}>描述需求</button>
              <button className={`btn btn-sm ${tab === 'fromText' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('fromText')}>从文本提取</button>
            </div>

            {tab === 'create' ? (
              <>
                <div className="section-title" style={{ fontSize: 18 }}>描述你想要的角色</div>
                <div className="field-hint" style={{ margin: '6px 0 12px' }}>
                  不用懂角色卡格式，怎么想就怎么写。复杂还是简单由 AI 自己判断。
                </div>
                <textarea
                  className="textarea"
                  rows={7}
                  placeholder={`例如：\n"一个现代都市的女酒馆老板，表面冷淡，实际上敏感慢热，我和她从陌生人开始……"`}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />

                <div className="field" style={{ marginTop: 14 }}>
                  <div className="section-sub">复杂程度（默认自动判断）</div>
                  <div className="section-head" style={{ marginTop: 6 }}>
                    {[['auto', '自动'], ['simple', '简单'], ['complex', '复杂']].map(([v, label]) => (
                      <button key={v} className={`btn btn-sm ${complexity === v ? 'btn-primary' : 'btn-ghost'}`}
                        onClick={() => setComplexity(v)}>{label}</button>
                    ))}
                  </div>
                </div>

                <button className="btn btn-primary" style={{ width: '100%', marginTop: 16 }} disabled={busy || !description.trim()}
                  onClick={generate}>
                  {busy ? '正在生成…' : '生成角色卡'}
                </button>

                <div className="field" style={{ marginTop: 22 }}>
                  <div className="section-sub">例如</div>
                  {EXAMPLES.map((e) => (
                    <div key={e} className="list-item" style={{ cursor: 'pointer', marginTop: 6 }} onClick={() => setDescription(e)}>{e}</div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="section-title" style={{ fontSize: 18 }}>从文本生成角色卡</div>
                <div className="field-hint" style={{ margin: '6px 0 12px' }}>
                  粘贴小说、人物设定、世界观文档或聊天记录，AI 会提取人物与世界观。
                </div>
                <textarea className="textarea" rows={12} value={text} onChange={(e) => setText(e.target.value)}
                  placeholder="把整段文本粘贴到这里…" />
                <button className="btn btn-primary" style={{ width: '100%', marginTop: 16 }} disabled={busy || !text.trim()}
                  onClick={extract}>
                  {busy ? '正在分析…' : '提取角色卡'}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <div className="card" style={{ padding: 18, marginBottom: 16 }}>
              <div className="section-title" style={{ fontSize: 20 }}>{card.name}</div>
              <div className="section-sub" style={{ marginTop: 4 }}>
                {card.tags?.length ? card.tags.map((t) => <span key={t} className="tag" style={{ marginRight: 4 }}>#{t}</span>) : null}
                {card.nsfw ? <span className="tag" style={{ marginLeft: 6 }}>成人向</span> : null}
                {card.loreCount ? <span className="tag" style={{ marginLeft: 6 }}>Lore {card.loreCount}</span> : null}
                {card.alternate_greetings?.length ? <span className="tag" style={{ marginLeft: 6 }}>备用开场白 {card.alternate_greetings.length}</span> : null}
              </div>

              <Section title="角色简介">{card.description}</Section>
              <Section title="性格">{card.personality}</Section>
              <Section title="场景">{card.scenario}</Section>
              <Section title="开场白">{card.first_mes}</Section>
              <Section title="示例对话">{card.mes_example}</Section>
              <Section title="作者说明">{card.creator_notes}</Section>
              <Section title="System Prompt">{card.system_prompt}</Section>
              <Section title="Post History Instructions">{card.post_history_instructions}</Section>
            </div>

            <div className="field">
              <div className="section-title" style={{ fontSize: 15 }}>继续修改</div>
              <div className="field-hint">例如「让她更慢热」「加一个和她关系复杂的男性角色」「把故事改成大学背景」。只改你说到的部分。</div>
              <div className="section-head" style={{ marginTop: 8 }}>
                <input className="input" style={{ flex: 1 }} value={edit} onChange={(e) => setEdit(e.target.value)}
                  placeholder="描述你想怎么改…" onKeyDown={(e) => { if (e.key === 'Enter' && edit.trim() && !busy) applyEdit(); }} />
                <button className="btn btn-sm" disabled={busy || !edit.trim()} onClick={applyEdit}>修改</button>
              </div>
              <div className="section-head" style={{ marginTop: 8, justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                {[['enrich', '扩写细节'], ['world', '扩展世界观'], ['npc', '加 NPC'], ['greetings', '加开场白'], ['simplify', '简化']].map(([mode, label]) => (
                  <button key={mode} className="btn btn-sm btn-ghost" disabled={busy} onClick={() => expand(mode)}>{label}</button>
                ))}
              </div>
            </div>

            <button className="btn btn-primary" style={{ width: '100%', marginTop: 18, padding: '13px 0', fontSize: 16 }}
              disabled={busy} onClick={instant}>
              {busy ? '导入中…' : '一键导入并开始'}
            </button>
            <div className="section-head" style={{ marginTop: 8, justifyContent: 'center' }}>
              <button className="btn btn-sm btn-ghost" onClick={openEditor} disabled={busy}>打开编辑器</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setCard(null)} disabled={busy}>重新生成</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
