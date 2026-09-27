import React from 'react';
import { avatarUrl, backgroundUrl } from '../api.js';
import Avatar from './Avatar.jsx';
import Icon from './Icons.jsx';

export default function ImmersiveProfile({ character, profile, onClose, onEdit }) {
  const cover = backgroundUrl(character.background) || avatarUrl(character.avatar);
  return (
    <aside className="immersive-profile" aria-label={`${character.name}的角色资料`}>
      {cover && <img className="immersive-profile-cover" src={cover} alt={character.name} />}
      <div className="immersive-profile-shade" />
      <div className="immersive-profile-top">
        <span className="immersive-profile-kicker">角色档案</span>
        <button className="immersive-profile-close" onClick={onClose} aria-label="返回"><Icon name="back" size={20} /></button>
      </div>
      <div className="immersive-profile-details">
        {character.creator && <div className="immersive-profile-creator">创作者 · {character.creator}</div>}
        <h2>{character.name}</h2>
        {character.description && <p className="immersive-profile-description">{character.description}</p>}
        {character.tags?.length > 0 && <div className="immersive-profile-tags">{character.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
        <div className="immersive-profile-people">
          <div className="immersive-profile-label">故事中的角色</div>
          <div className="immersive-profile-person"><Avatar avatar={character.avatar} name={character.name} size={32} /><span>{character.name}</span></div>
          <div className="immersive-profile-person"><Avatar avatar={profile.avatar} name={profile.nickname} size={32} /><span>{profile.nickname}</span></div>
        </div>
        <button className="immersive-profile-edit" onClick={onEdit}><Icon name="edit" size={16} /> 编辑角色设定</button>
      </div>
    </aside>
  );
}
