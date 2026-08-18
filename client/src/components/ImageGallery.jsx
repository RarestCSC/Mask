import React, { useEffect, useState } from 'react';
import { api, imageUrl } from '../api.js';
import Modal from './Modal.jsx';
import ImageLightbox from './ImageLightbox.jsx';

export default function ImageGallery({ characterId, onClose }) {
  const [items, setItems] = useState([]);
  const [lightbox, setLightbox] = useState(null);
  useEffect(() => { api.listImages(characterId).then(setItems).catch(() => {}); }, [characterId]);
  return (
    <Modal title="生成记录" onClose={onClose}>
      {items.length === 0 ? (
        <div className="empty" style={{ padding: '24px 0' }}>还没有生成图片</div>
      ) : (
        <div className="gallery-grid">
          {items.map((it) => (
            <img key={it.id} src={imageUrl(it.file)} className="gallery-img" onClick={() => setLightbox(imageUrl(it.file))} alt="" />
          ))}
        </div>
      )}
      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </Modal>
  );
}
