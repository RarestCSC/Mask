import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

const TYPES = ['fact', 'preference', 'event', 'relationship', 'other'];

export default function Memory() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [character, setCharacter] = useState(null);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ type: 'fact', content: '', keywords: '' });
  const [editing, setEditing] = useState(null);   // { id, type, content, importance }
  const [confirmState, setConfirmState] = useState(null);

  const load = () => api.listMemories(id).then(setItems).catch((e) => toast(e.message, 'err'));
  useEffect(() => {
    api.getCharacter(id).then(setCharacter).catch(() => {});
    load();
  }, [id]);

  const add = async () => {
    if (!form.content.trim()) { toast('请填写记忆内容', 'err'); return; }
    try {
      await api.addMemory(id, { type: form.type, content: form.content.trim(), keywords: form.keywords.split(',').map((s) => s.trim()).filter(Boolean) });
      setForm({ type: 'fact', content: '', keywords: '' });
      toast('已添加记忆'); load();
    } catch (e) { toast(e.message, 'err'); }
  };

  const pin = (m) => api.pinMemory(id, m.id, !m.pinned).then(() => load()).catch((e) => toast(e.message, 'err'));

  const saveEdit = async () => {
    if (!editing?.content?.trim()) { toast('内容不能为空', 'err'); return; }
    try {
      await api.editMemory(id, editing.id, { content: editing.content.trim(), type: editing.type, importance: editing.importance });
      setEditing(null);
      toast('已保存');
      load();
    } catch (e) { toast(e.message, 'err'); }
  };
  const del = (m) => setConfirmState({
    title: '删除记忆', message: '删除这条记忆？', confirmText: '删除', danger: true,
    onConfirm: () => { setConfirmState(null); api.deleteMemory(id, m.id).then(load).catch((e) => toast(e.message, 'err')); },
  });
  const delAll = () => setConfirmState({
    title: '清空记忆', message: '清空该角色的全部记忆？', confirmText: '清空全部', danger: true,
    onConfirm: () => { setConfirmState(null); api.deleteAllMemories(id).then(() => { setItems([]); toast('已清空记忆'); }).catch((e) => toast(e.message, 'err')); },
  });

  return (
    <div className="chat-shell">
      <div className="topbar">
        <button className="btn btn-icon btn-ghost" onClick={() => navigate(`/chat/${id}`)}><Icon name="back" size={22} /></button>
        <div className="topbar-title">{character?.name || '记忆库'}</div>
        <div className="topbar-spacer" />
        <div className="section-sub">共 {items.length} 条</div>
      </div>
      <div className="page page-narrow" style={{ paddingTop: 12 }}>

      <div style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: 16, marginBottom: 22 }}>
        <div className="field" style={{ marginBottom: 10 }}><label>手动添加记忆</label>
          <textarea className="textarea" style={{ minHeight: 60 }} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="例如：用户喜欢在深夜喝红茶" />
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto' }} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <input className="input" style={{ flex: 1, minWidth: 150 }} value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} placeholder="关键词（逗号分隔，便于检索）" />
          <button className="btn btn-primary" onClick={add}><Icon name="plus" size={15} /> 添加</button>
        </div>
        <div className="field-hint" style={{ marginTop: 8 }}>也可在聊天中输入 <b>@记住：内容</b> 即时记录</div>
      </div>

      {items.length === 0 ? (
        <div className="empty"><div className="empty-icon">🧠</div><div>还没有记忆。聊天时系统会自动抽取，或手动添加。</div></div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
            <button className="btn btn-danger btn-sm" onClick={delAll}><Icon name="trash" size={14} /> 清空全部</button>
          </div>
          {items.map((m) => (
            <div key={m.id} className={`list-item ${m.pinned ? 'pinned' : ''}`}>
              <span className={`pill pill-${m.type}`}>{m.type}</span>
              <div style={{ flex: 1 }}>
                {editing?.id === m.id ? (
                  <>
                    <textarea className="textarea" style={{ minHeight: 60 }} value={editing.content}
                      onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <select className="select" style={{ width: 'auto' }} value={editing.type} onChange={(e) => setEditing({ ...editing, type: e.target.value })}>
                        {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                      <label style={{ fontSize: 12, color: 'var(--ink-soft)' }}>重要度
                        <input className="input" type="number" min="0" max="1" step="0.1" style={{ width: 80, marginLeft: 6 }}
                          value={editing.importance} onChange={(e) => setEditing({ ...editing, importance: parseFloat(e.target.value) })} />
                      </label>
                      <button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>取消</button>
                      <button className="btn btn-sm btn-primary" onClick={saveEdit}>保存</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ lineHeight: 1.55 }}>{m.content}</div>
                    {m.keywords?.length > 0 && <div style={{ marginTop: 6 }}>{m.keywords.map((k) => <span key={k} className="tag" style={{ marginRight: 5 }}>#{k}</span>)}</div>}
                    <div className="field-hint" style={{ marginTop: 4 }}>{m.source === 'auto' ? '自动抽取' : '手动'} · 重要度 {m.importance?.toFixed?.(1) ?? m.importance}</div>
                  </>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button className="btn btn-icon btn-ghost btn-sm" title="编辑" onClick={() => setEditing({ id: m.id, type: m.type, content: m.content, importance: m.importance ?? 0.5 })}><Icon name="edit" size={15} /></button>
                <button className="btn btn-icon btn-ghost btn-sm" title={m.pinned ? '取消锚定' : '锚定（始终注入）'} onClick={() => pin(m)} style={{ color: m.pinned ? 'var(--accent-strong)' : '' }}><Icon name="pin" size={15} /></button>
                <button className="btn btn-icon btn-ghost btn-sm" title="删除" onClick={() => del(m)}><Icon name="trash" size={15} /></button>
              </div>
            </div>
          ))}
        </>
      )}
      </div>
      {confirmState && <ConfirmDialog {...confirmState} onCancel={() => setConfirmState(null)} />}
    </div>
  );
}
