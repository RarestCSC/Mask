import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, avatarUrl } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useGoBack from '../hooks/useGoBack.js';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';

function fileToPng(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = 512;
      const cv = document.createElement('canvas');
      cv.width = s; cv.height = s;
      const ctx = cv.getContext('2d');
      const scale = Math.max(s / img.width, s / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
      cv.toBlob((b) => resolve(new File([b], 'avatar.png', { type: 'image/png' })), 'image/png');
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

const EMPTY = { name: '', description: '', personality: '', scenario: '', first_mes: '', mes_example: '', creator: '', tags: '', talkativeness: 0.5, nsfw: false, minor: false, voice: null };

export default function Editor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const goBack = useGoBack(id ? `/chat/${id}` : '/characters');
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarChanged, setAvatarChanged] = useState(false);
  const [existingAvatar, setExistingAvatar] = useState(null);
  const [saving, setSaving] = useState(false);
  const [voices, setVoices] = useState({ preset: [], custom: [] });
  const fileRef = useRef();

  useEffect(() => {
    if (!id) return;
    api.getCharacter(id).then((c) => {
      setForm({ ...EMPTY, ...c, tags: (c.tags || []).join(', ') });
      setExistingAvatar(c.avatar);
    }).catch((e) => toast(e.message, 'err'));
  }, [id]);

  useEffect(() => { api.listVoices().then(setVoices).catch(() => {}); }, []);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setVoice = (k, v) => setForm((f) => ({ ...f, voice: { voice: '', speed: 1, replyVoice: false, ...(f.voice || {}), [k]: v } }));
  const previewVoice = async () => {
    const v = form.voice && form.voice.voice;
    if (!v) return;
    try {
      const r = await api.previewVoice(v, `你好，我是${form.name || '我'}。`);
      const a = new Audio(r.url); a.play();
    } catch (e) { toast(e.message, 'err'); }
  };

  const onPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { const png = await fileToPng(file); setAvatarFile(png); setAvatarChanged(true); }
    catch { toast('图片读取失败', 'err'); }
  };

  const save = async () => {
    if (!form.name.trim()) { toast('请填写角色名称', 'err'); return; }
    setSaving(true);
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => {
      if (k === 'tags') fd.append('tags', v);
      else if (k === 'voice') fd.append('voice', v ? JSON.stringify(v) : '');
      else fd.append(k, v);
    });
    if (avatarChanged && avatarFile) fd.append('avatar', avatarFile);
    try {
      const saved = id ? await api.updateCharacter(id, fd) : await api.createCharacter(fd);
      toast(id ? '已保存' : '角色已创建');
      navigate(`/chat/${saved.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  const preview = avatarChanged && avatarFile ? URL.createObjectURL(avatarFile) : avatarUrl(existingAvatar);

  return (
    <div className="chat-shell">
      <div className="topbar">
        <button className="btn btn-icon btn-ghost" onClick={goBack}><Icon name="back" size={22} /></button>
        <div className="topbar-title">{id ? '编辑角色' : '新建角色'}</div>
        <div className="topbar-spacer" />
      </div>
      <div className="page page-narrow" style={{ paddingTop: 12 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 20 }}>
        {preview ? <img className="avatar" src={preview} width={64} height={64} style={{ width: 64, height: 64 }} alt="" />
          : <Avatar name={form.name} size={64} />}
        <div>
          <button className="btn btn-sm" onClick={() => fileRef.current?.click()}><Icon name="import" size={15} /> 选择头像</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPick} />
          <div className="field-hint" style={{ marginTop: 6 }}>自动转换为 PNG，可随角色卡导出</div>
        </div>
      </div>

      <div className="field"><label>名称 *</label><input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：夜刃" /></div>
      <div className="field"><label>简介 / 描述</label><textarea className="textarea" value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="角色的背景、外貌、身份…" /></div>
      <div className="field"><label>性格</label><textarea className="textarea" value={form.personality} onChange={(e) => set('personality', e.target.value)} placeholder="开朗、傲娇、冷静…" /></div>
      <div className="field"><label>场景</label><input className="input" value={form.scenario} onChange={(e) => set('scenario', e.target.value)} placeholder="雨夜的酒馆吧台前…" /></div>
      <div className="field"><label>开场白</label><textarea className="textarea" value={form.first_mes} onChange={(e) => set('first_mes', e.target.value)} placeholder="（用户进入对话时的第一句话）" /></div>
      <div className="field"><label>示例对话</label><textarea className="textarea" value={form.mes_example} onChange={(e) => set('mes_example', e.target.value)} placeholder="可选，用于约束语气" /></div>
      <div className="field"><label>创建者</label><input className="input" value={form.creator} onChange={(e) => set('creator', e.target.value)} /></div>
      <div className="field"><label>标签（逗号分隔）</label><input className="input" value={form.tags} onChange={(e) => set('tags', e.target.value)} placeholder="骑士, 沉默寡言" /></div>
      <div className="field">
        <label>话痨程度：{form.talkativeness}</label>
        <input type="range" min="0" max="1" step="0.1" value={form.talkativeness} onChange={(e) => set('talkativeness', parseFloat(e.target.value))} />
      </div>
      <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <input id="nsfw" type="checkbox" checked={!!form.nsfw} onChange={(e) => set('nsfw', e.target.checked)} />
        <label htmlFor="nsfw" style={{ marginBottom: 0 }}>允许 NSFW（成人/暴力等敏感内容）</label>
      </div>
      <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <input id="minor" type="checkbox" checked={!!form.minor} onChange={(e) => set('minor', e.target.checked)} />
        <label htmlFor="minor" style={{ marginBottom: 0 }}>未成年角色（禁止生图与 NSFW）</label>
      </div>

      <div className="field">
        <label>语音音色</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select className="select" value={(form.voice && form.voice.voice) || ''} onChange={(e) => setVoice('voice', e.target.value)}>
            <option value="">不使用语音</option>
            {(voices.preset || []).map((v) => <option key={v} value={v}>{v}</option>)}
            {(voices.custom || []).map((v) => <option key={v.id} value={v.uri}>{v.name}</option>)}
          </select>
          {(form.voice && form.voice.voice) && <button className="btn btn-sm" type="button" onClick={previewVoice}><Icon name="play" size={14} /> 试听</button>}
        </div>
      </div>
      {(form.voice && form.voice.voice) && (
        <>
          <div className="field">
            <label>语速：{((form.voice && form.voice.speed) || 1).toFixed(1)}</label>
            <input type="range" min="0.5" max="1.5" step="0.1" value={(form.voice && form.voice.speed) || 1} onChange={(e) => setVoice('speed', parseFloat(e.target.value))} />
          </div>
          <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <input id="replyVoice" type="checkbox" checked={!!(form.voice && form.voice.replyVoice)} onChange={(e) => setVoice('replyVoice', e.target.checked)} />
            <label htmlFor="replyVoice" style={{ marginBottom: 0 }}>语音回复（角色用语音回你）</label>
          </div>
        </>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        <button className="btn" onClick={goBack}>取消</button>
      </div>
      </div>
    </div>
  );
}
