import { useEffect, useState, useRef } from 'react';
import { api } from '../api.js';

const KEY = 'mask:userProfile';

// 本地缓存：仅用于首屏即时渲染，避免网络往返期间的空白头像。
// 权威数据来源是服务端 /api/profile（存于 SQLite），保证 PC 与移动端同步。
function readCache() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { nickname: '我', avatar: null };
    const parsed = JSON.parse(raw);
    return { nickname: parsed.nickname || '我', avatar: parsed.avatar || null };
  } catch {
    return { nickname: '我', avatar: null };
  }
}

function writeCache(p) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export function getProfile() {
  return readCache();
}

export function setProfile(profile) {
  // 旧同步接口保留兼容：直接写缓存并派发事件
  const next = { nickname: profile.nickname || '我', avatar: profile.avatar || null };
  writeCache(next);
  window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
  return next;
}

export default function useUserProfile() {
  const [profile, setLocal] = useState(readCache);
  const loaded = useRef(false);

  // 挂载时从服务端拉取权威资料，覆盖本地缓存
  useEffect(() => {
    let alive = true;
    const local = readCache();
    const localHasData = local.avatar || (local.nickname && local.nickname !== '我');
    api.getProfile()
      .then((p) => {
        if (!alive) return;
        const serverEmpty = !p.avatar && (!p.nickname || p.nickname === '我');
        if (serverEmpty && localHasData) {
          // 一次性迁移：本地已有资料但服务端还没有，把本地资料上传到服务端
          api.saveProfile(local).catch(() => {});
          // 本地保持不变
          loaded.current = true;
          return;
        }
        const next = { nickname: p.nickname || '我', avatar: p.avatar || null };
        writeCache(next);
        setLocal(next);
        loaded.current = true;
      })
      .catch(() => { loaded.current = true; });
    return () => { alive = false; };
  }, []);

  // 跨标签页同步（同设备）
  useEffect(() => {
    const onStorage = (e) => { if (e.key === KEY) setLocal(readCache()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = (patch) => {
    // 乐观更新本地，再异步写服务端
    const optimistic = { ...profile, ...patch };
    setLocal(optimistic);
    writeCache(optimistic);
    api.saveProfile(patch).then((saved) => {
      const next = { nickname: saved.nickname || '我', avatar: saved.avatar || null };
      writeCache(next);
      setLocal(next);
    }).catch(() => { /* 失败则保留本地，下次挂载会重新拉取 */ });
  };

  return { profile, update };
}
