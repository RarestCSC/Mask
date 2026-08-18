import React from 'react';
import { avatarUrl } from '../api.js';

export default function Avatar({ avatar, name = '', size = 44, className = '' }) {
  const url = avatar && (avatar.startsWith('data:') || avatar.startsWith('http')) ? avatar : avatarUrl(avatar);
  const initial = (name || '?').trim().charAt(0) || '?';
  const cls = `avatar${className ? ' ' + className : ''}`;
  if (url) {
    return <img className={cls} src={url} alt={name} width={size} height={size} style={{ width: size, height: size, fontSize: size * 0.4 }} />;
  }
  return <div className={cls} style={{ width: size, height: size, fontSize: size * 0.4 }}>{initial}</div>;
}
