import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, avatarUrl } from '../api.js';
import { useToast } from './Toast.jsx';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';
import Modal from './Modal.jsx';

function download(url) { const a = document.createElement('a'); a.href = url; a.click(); }

export default function CharacterMenu({ character, onClose, onDeleted }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const doDelete = async () => {
    setDeleting(true);
    try {
      await api.deleteCharacter(character.id);
      toast('已删除角色');
      onDeleted?.(character);
      onClose();
    } catch (e) {
      toast(e.message, 'err');
      setDeleting(false);
      setConfirmDel(false);
    }
  };

  const items = [
    { icon: 'chat', label: '开始聊天', action: () => { onClose(); navigate(`/chat/${character.id}`); } },
    { icon: 'edit', label: '编辑角色', action: () => { onClose(); navigate(`/editor/${character.id}`); } },
    { icon: 'memory', label: '记忆', action: () => { onClose(); navigate(`/character/${character.id}/memory`); } },
    { icon: 'book', label: '世界书', action: () => { onClose(); navigate(`/character/${character.id}/lore`); } },
    { icon: 'download', label: '导出 JSON', action: () => download(api.exportJsonUrl(character.id)) },
    { icon: 'download', label: '导出 PNG', action: () => download(api.exportPngUrl(character.id)) },
    { icon: 'trash', label: '删除角色', danger: true, action: () => setConfirmDel(true) },
  ];

  return (
    <>
      <Modal title={character.name} onClose={onClose}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <Avatar avatar={character.avatar} name={character.name} size={48} />
          <div style={{ fontWeight: 600, fontSize: 16 }}>{character.name}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map((it) => (
            <button
              key={it.label}
              className={`btn btn-ghost ${it.danger ? 'btn-danger' : ''}`}
              style={{ justifyContent: 'flex-start', gap: 10 }}
              onClick={it.action}
            >
              <Icon name={it.icon} size={16} /> {it.label}
            </button>
          ))}
        </div>
      </Modal>

      {confirmDel && (
        <Modal
          title="删除角色"
          onClose={() => setConfirmDel(false)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDel(false)} disabled={deleting}>保留</button>
              <button className="btn btn-danger" onClick={doDelete} disabled={deleting}>{deleting ? '删除中…' : '删除角色'}</button>
            </>
          }
        >
          <p style={{ lineHeight: 1.6 }}>确定要删除 <b>{character.name}</b> 吗？该角色的所有聊天记录、长期记忆与世界书条目将一并永久删除，无法恢复。</p>
        </Modal>
      )}
    </>
  );
}
