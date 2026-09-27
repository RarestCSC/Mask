import React from 'react';
import Modal from './Modal.jsx';

// 应用内确认弹窗：不依赖 window.confirm()（Electron 与 iOS Safari 上行为不稳定）。
export default function ConfirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger = false, busy = false, onConfirm, onCancel }) {
  return (
    <Modal
      title={title}
      onClose={busy ? undefined : onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel} disabled={busy}>{cancelText}</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? '处理中…' : confirmText}
          </button>
        </>
      }
    >
      <p style={{ lineHeight: 1.6, margin: 0 }}>{message}</p>
    </Modal>
  );
}
