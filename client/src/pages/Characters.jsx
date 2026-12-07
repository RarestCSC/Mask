import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';

function download(url) { const a = document.createElement('a'); a.href = url; a.click(); }

export default function Characters() {
  const navigate = useNavigate();
  const toast = useToast();
  const [chars, setChars] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  const [menuFor, setMenuFor] = useState(null);
  const [delTarget, setDelTarget] = useState(null);

  const load = () => { setLoading(true); api.listCharacters().then(setChars).catch((e) => toast(e.message, 'err')).finally(() => setLoading(false)); };
  useEffect(load, []);

  const allTags = useMemo(() => [...new Set(chars.flatMap((c) => c.tags || []))], [chars]);
  const filtered = useMemo(() => {
    const k = q.trim().toLowerCase();
    return chars.filter((c) => {
      if (tag && !(c.tags || []).includes(tag)) return false;
      if (!k) return true;
      return (c.name + ' ' + (c.description || '') + ' ' + (c.tags || []).join(' ')).toLowerCase().includes(k);
    });
  }, [chars, q, tag]);

  const doDelete = async () => {
    try { await api.deleteCharacter(delTarget.id); setChars((c) => c.filter((x) => x.id !== delTarget.id)); toast('已删除角色'); }
    catch (e) { toast(e.message, 'err'); } finally { setDelTarget(null); }
  };

  return (
    <div className="chat-shell">
      <div className="topbar">
        <div className="topbar-title">角色库</div>
        <div className="topbar-spacer" />
        <button className="btn btn-sm" onClick={() => navigate('/create')}><Icon name="spark" size={15} /> AI 创建</button>
        <button className="btn btn-sm btn-ghost" onClick={() => navigate('/import')}><Icon name="import" size={16} /> 导入 / 粘贴</button>
        <button className="btn btn-icon btn-ghost" onClick={() => navigate('/editor')}><Icon name="plus" size={20} /></button>
      </div>

      <div className="page" style={{ maxWidth: 900, paddingTop: 8 }}>
        <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-faint)' }}><Icon name="search" size={16} /></span>
            <input className="input" style={{ paddingLeft: 36, background: 'var(--bg-2)', border: 'none' }} placeholder="搜索名称、描述或标签…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {allTags.length > 0 && (
            <select className="select" style={{ width: 'auto', borderColor: 'var(--line)' }} value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">全部标签</option>
              {allTags.map((t) => <option key={t} value={t}>#{t}</option>)}
            </select>
          )}
        </div>

        {loading ? <div className="section-sub">加载中…</div>
          : filtered.length === 0 ? (
            <div className="empty" style={{ border: '1.5px dashed var(--line)', borderRadius: 16, marginTop: 12 }}>
              <div className="empty-icon">🎭</div>
              <div>还没有角色，点击右上角 + 新建，或去「导入」页加载角色卡。</div>
            </div>
          ) : (
            <div className="char-grid">
              {filtered.map((c) => (
                <div key={c.id} className="char-card" onClick={() => navigate(`/chat/${c.id}`)}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
                    <Avatar avatar={c.avatar} name={c.name} size={52} />
                    <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <div className="char-card-name">{c.name}</div>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                        {(c.tags || []).slice(0, 3).map((t) => <span key={t} className="tag">#{t}</span>)}
                      </div>
                    </div>
                    <button className="btn btn-icon btn-ghost" onClick={(e) => { e.stopPropagation(); setMenuFor(c); }}><Icon name="spark" size={18} /></button>
                  </div>
                  <div className="char-card-desc" style={{ width: '100%', textAlign: 'left' }}>{c.description || c.personality || '（暂无描述）'}</div>
                </div>
              ))}
            </div>
          )}
      </div>

      {menuFor && (
        <Modal title={menuFor.name} onClose={() => setMenuFor(null)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); navigate(`/chat/${menuFor.id}`); }}><Icon name="chat" size={16} /> 开始聊天</button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); navigate(`/editor/${menuFor.id}`); }}><Icon name="edit" size={16} /> 编辑角色</button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); navigate(`/character/${menuFor.id}/memory`); }}><Icon name="memory" size={16} /> 记忆</button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); navigate(`/character/${menuFor.id}/lore`); }}><Icon name="book" size={16} /> 世界书</button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); download(api.exportJsonUrl(menuFor.id)); }}><Icon name="download" size={16} /> 导出 JSON</button>
            <button className="btn btn-ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); download(api.exportPngUrl(menuFor.id)); }}><Icon name="download" size={16} /> 导出 PNG</button>
            <button className="btn btn-danger" style={{ justifyContent: 'flex-start' }} onClick={() => { setMenuFor(null); setDelTarget(menuFor); }}><Icon name="trash" size={16} /> 删除角色</button>
          </div>
        </Modal>
      )}

      {delTarget && (
        <Modal title="删除角色" onClose={() => setDelTarget(null)}
          footer={<>
            <button className="btn" onClick={() => setDelTarget(null)}>保留</button>
            <button className="btn btn-danger" onClick={doDelete}>删除角色</button>
          </>}>
          <p style={{ lineHeight: 1.6 }}>确定要删除 <b>{delTarget.name}</b> 吗？该角色的所有聊天记录、长期记忆与世界书条目将一并永久删除，无法恢复。</p>
        </Modal>
      )}
    </div>
  );
}
