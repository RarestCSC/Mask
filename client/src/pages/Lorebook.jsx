import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function Lorebook() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [character, setCharacter] = useState(null);
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null); // null=none, {} = new, obj = edit
  const [form, setForm] = useState({ keys: '', content: '', enabled: 1, case_sensitive: 0, order_idx: 0, depth: 3, constant: 0, secondary: '', probability: 100, position: 'before_char' });
  const [confirmState, setConfirmState] = useState(null);

  const load = () => api.listLore(id).then(setItems).catch((e) => toast(e.message, 'err'));
  useEffect(() => { api.getCharacter(id).then(setCharacter).catch(() => {}); load(); }, [id]);

  const openNew = () => { setForm({ keys: '', content: '', enabled: 1, case_sensitive: 0, order_idx: items.length, depth: 3, constant: 0, secondary: '', probability: 100, position: 'before_char' }); setEditing({}); };
  const openEdit = (e) => {
    let keys = [];
    let secondary = [];
    try { keys = JSON.parse(e.keys || '[]'); } catch { keys = []; }
    try { secondary = JSON.parse(e.secondary_keys || '[]'); } catch { secondary = []; }
    setForm({
      keys: keys.join(', '), content: e.content, enabled: e.enabled, case_sensitive: e.case_sensitive,
      order_idx: e.order_idx, depth: e.depth, constant: e.constant ? 1 : 0,
      secondary: secondary.join(', '), probability: e.probability ?? 100, position: e.position || 'before_char',
    });
    setEditing(e);
  };

  const save = async () => {
    if (!form.constant && !form.keys.trim()) { toast('关键词与内容均必填（常驻条目可留空关键词）', 'err'); return; }
    if (!form.content.trim()) { toast('关键词与内容均必填', 'err'); return; }
    const payload = {
      keys: form.keys.split(',').map((s) => s.trim()).filter(Boolean),
      secondary_keys: form.secondary.split(',').map((s) => s.trim()).filter(Boolean),
      content: form.content.trim(), enabled: form.enabled ? 1 : 0, case_sensitive: form.case_sensitive ? 1 : 0,
      order_idx: Number(form.order_idx) || 0, depth: Number(form.depth) || 3,
      constant: form.constant ? 1 : 0, probability: Number(form.probability) || 100, position: form.position,
    };
    try {
      if (editing.id) await api.updateLore(id, editing.id, payload); else await api.createLore(id, payload);
      setEditing(null); toast('已保存'); load();
    } catch (e) { toast(e.message, 'err'); }
  };

  const del = (e) => setConfirmState({
    title: '删除条目', message: '删除这条世界书条目？', confirmText: '删除', danger: true,
    onConfirm: () => { setConfirmState(null); api.deleteLore(id, e.id).then(load).catch((er) => toast(er.message, 'err')); },
  });
  const toggle = (e) => api.updateLore(id, e.id, { enabled: e.enabled ? 0 : 1 }).then(load).catch((er) => toast(er.message, 'err'));

  return (
    <div className="chat-shell">
      <div className="topbar">
        <button className="btn btn-icon btn-ghost" onClick={() => navigate(`/chat/${id}`)}><Icon name="back" size={22} /></button>
        <div className="topbar-title">{character?.name || '世界书'}</div>
        <div className="topbar-spacer" />
        <div className="section-sub">共 {items.length} 条</div>
      </div>
      <div className="page page-narrow" style={{ paddingTop: 12 }}>

      <button className="btn btn-primary" onClick={openNew} style={{ marginBottom: 18 }}><Icon name="plus" size={15} /> 新增条目</button>

      {items.length === 0 ? (
        <div className="empty"><div className="empty-icon">📖</div><div>还没有世界书条目。当对话中提到关键词时，对应背景会自动注入。</div></div>
      ) : (
        items.map((e) => {
          const keys = JSON.parse(e.keys || '[]');
          return (
            <div key={e.id} className={`list-item ${e.enabled ? '' : 'pinned'}`} style={!e.enabled ? { opacity: 0.6 } : {}}>
              <div style={{ flex: 1 }}>
                <div>{keys.map((k) => <span key={k} className="tag" style={{ marginRight: 5 }}>{k}</span>)}</div>
                <div style={{ marginTop: 8, color: 'var(--ink-soft)', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{e.content.length > 160 ? e.content.slice(0, 160) + '…' : e.content}</div>
                <div className="field-hint" style={{ marginTop: 4 }}>
                  {e.constant ? '常驻（始终注入）' : (e.enabled ? '已启用' : '已停用')}
                  {' · '}优先级 {e.order_idx} · 深度 {e.depth}
                  {e.constant ? '' : ` · 触发概率 ${e.probability ?? 100}%`}
                  {e.case_sensitive ? ' · 区分大小写' : ''}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button className="btn btn-icon btn-ghost btn-sm" title={e.enabled ? '停用' : '启用'} onClick={() => toggle(e)} style={{ color: e.enabled ? 'var(--accent-strong)' : '' }}><Icon name="check" size={15} /></button>
                <button className="btn btn-icon btn-ghost btn-sm" title="编辑" onClick={() => openEdit(e)}><Icon name="edit" size={15} /></button>
                <button className="btn btn-icon btn-ghost btn-sm" title="删除" onClick={() => del(e)}><Icon name="trash" size={15} /></button>
              </div>
            </div>
          );
        })
      )}

      {editing && (
        <Modal title={editing.id ? '编辑条目' : '新增条目'} onClose={() => setEditing(null)}
          footer={<><button className="btn" onClick={() => setEditing(null)}>取消</button><button className="btn btn-primary" onClick={save}>保存</button></>}>
          <div className="field"><label>触发关键词（逗号分隔）</label><input className="input" value={form.keys} onChange={(e) => setForm({ ...form, keys: e.target.value })} placeholder="例如：魔法, 学院" /></div>
          <div className="field"><label>次级关键词（可选，逗号分隔）</label><input className="input" value={form.secondary} onChange={(e) => setForm({ ...form, secondary: e.target.value })} placeholder="填写后必须同时命中其一才注入" /></div>
          <div className="field"><label>注入内容</label><textarea className="textarea" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="当关键词出现时注入的背景设定…" /></div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={!!form.constant} onChange={(e) => setForm({ ...form, constant: e.target.checked ? 1 : 0 })} /> 常驻（始终注入）</label>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={!!form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked ? 1 : 0 })} /> 启用</label>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked={!!form.case_sensitive} onChange={(e) => setForm({ ...form, case_sensitive: e.target.checked ? 1 : 0 })} /> 区分大小写</label>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}>优先级 <input type="number" className="input" style={{ width: 70 }} value={form.order_idx} onChange={(e) => setForm({ ...form, order_idx: e.target.value })} /></label>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}>深度 <input type="number" className="input" style={{ width: 70 }} value={form.depth} onChange={(e) => setForm({ ...form, depth: e.target.value })} /></label>
            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 14 }}>概率 <input type="number" min="1" max="100" className="input" style={{ width: 70 }} value={form.probability} onChange={(e) => setForm({ ...form, probability: e.target.value })} /></label>
          </div>
        </Modal>
      )}
      {confirmState && <ConfirmDialog {...confirmState} onCancel={() => setConfirmState(null)} />}
      </div>
    </div>
  );
}
