import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { api, avatarUrl, backgroundUrl, expressionUrl } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useGoBack from '../hooks/useGoBack.js';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import Modal from '../components/Modal.jsx';
import { parseCharacterCardText } from '../card.js';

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

const EMPTY = { name: '', description: '', personality: '', scenario: '', first_mes: '', mes_example: '', creator: '', tags: '', talkativeness: 0.5, nsfw: false, minor: false, voice: null, chat_mode: 'bubble', rich_ui: false, reply_language: 'auto', background: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [] };

// character.adult 存的是 { text, json }；编辑器只需要可读文本
function adultToText(adult) {
  if (!adult) return '';
  if (typeof adult === 'string') return adult;
  if (typeof adult.text === 'string') return adult.text;
  try { return JSON.stringify(adult.json ?? adult, null, 2); } catch { return ''; }
}

function parseParams(raw) {
  let p = raw;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = null; } }
  const out = { temperature: '', maxTokens: '', presencePenalty: '', frequencyPenalty: '' };
  if (p && typeof p === 'object') {
    for (const key of Object.keys(out)) if (p[key] != null) out[key] = String(p[key]);
  }
  return out;
}

export default function Editor() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack(id ? `/chat/${id}` : '/characters');
  const toast = useToast();
  const [form, setForm] = useState(() => ({ ...EMPTY, ...(location.state?.card || {}) }));
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarChanged, setAvatarChanged] = useState(false);
  const [backgroundFile, setBackgroundFile] = useState(null);
  const [existingAvatar, setExistingAvatar] = useState(null);
  const [saving, setSaving] = useState(false);
  const [rawOpen, setRawOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [rawError, setRawError] = useState('');
  const [adultText, setAdultText] = useState('');
  const [params, setParams] = useState({ temperature: '', maxTokens: '', presencePenalty: '', frequencyPenalty: '' });

  // 打开 Raw JSON：优先取导入时的原始卡片；取不到（手动新建 / 旧数据）就用当前表单拼一份 V2。
  // 以前 404 会直接抛错进 catch，兜底逻辑永远执行不到。
  const openRaw = async () => {
    setRawError('');
    let remote = null;
    if (id) { try { remote = await api.characterRaw(id); } catch { remote = null; } }
    setRawText(JSON.stringify(remote || {
      spec: 'chara_card_v2', spec_version: '2.0',
      data: {
        name: form.name, description: form.description, personality: form.personality,
        scenario: form.scenario, first_mes: form.first_mes, mes_example: form.mes_example,
        creator: form.creator, creator_notes: form.creator_notes || '',
        system_prompt: form.system_prompt, post_history_instructions: form.post_history_instructions,
        alternate_greetings: form.alternate_greetings, tags: (form.tags || '').split(',').map((s) => s.trim()).filter(Boolean),
        extensions: { mask: { chat_mode: form.chat_mode, rich_ui: !!form.rich_ui, reply_language: form.reply_language } },
      },
    }, null, 2));
    setRawOpen(true);
  };

  // 把 Raw JSON 解析结果合并进可视化表单（未知字段原样保留到 raw_card）
  const applyRaw = () => {
    try {
      const obj = JSON.parse(rawText);
      const data = obj?.data && typeof obj.data === 'object' ? obj.data : obj;
      if (!data || typeof data !== 'object') throw new Error('不是有效的角色卡对象');
      const str = (v) => (Array.isArray(v) ? v.join('\n') : (v == null ? '' : String(v)));
      setForm((f) => ({
        ...f,
        name: data.name || f.name,
        description: data.description ?? f.description,
        personality: data.personality ?? f.personality,
        scenario: data.scenario ?? f.scenario,
        first_mes: data.first_mes ?? f.first_mes,
        mes_example: data.mes_example ?? f.mes_example,
        creator: data.creator ?? f.creator,
        creator_notes: data.creator_notes ?? f.creator_notes,
        system_prompt: data.system_prompt ?? f.system_prompt,
        post_history_instructions: data.post_history_instructions ?? f.post_history_instructions,
        alternate_greetings: Array.isArray(data.alternate_greetings) ? data.alternate_greetings : f.alternate_greetings,
        tags: Array.isArray(data.tags) ? data.tags.join(', ') : (typeof data.tags === 'string' ? data.tags : f.tags),
        chat_mode: data.extensions?.mask?.chat_mode || f.chat_mode,
        rich_ui: data.extensions?.mask?.rich_ui ?? f.rich_ui,
        reply_language: data.extensions?.mask?.reply_language || f.reply_language,
        raw_data: JSON.stringify(obj),   // 保留未知字段，保存时写回 raw_card
      }));
      setRawError('');
      setRawOpen(false);
      toast('已应用到表单，保存后生效');
    } catch (e) {
      setRawError('JSON 解析失败：' + e.message);
    }
  };
  const [voices, setVoices] = useState({ preset: [], custom: [] });
  const [expressionName, setExpressionName] = useState('joy');
  const [expressionFile, setExpressionFile] = useState(null);
  const [expressionBusy, setExpressionBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(!id);
  const [pasteText, setPasteText] = useState('');
  const fileRef = useRef();
  // 自定义音色上传
  const [voiceModal, setVoiceModal] = useState(false);
  const [vName, setVName] = useState('');
  const [vText, setVText] = useState('');
  const [vFile, setVFile] = useState(null);
  const [vBusy, setVBusy] = useState(false);
  const vFileRef = useRef();

  useEffect(() => {
    if (!id) return;
    api.getCharacter(id).then((c) => {
      setForm({ ...EMPTY, ...c, tags: (c.tags || []).join(', ') });
      setExistingAvatar(c.avatar);
      setAdultText(adultToText(c.adult));
      setParams(parseParams(c.params));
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

  // 选参考音频：先本地校验时长（克隆要求 ≤30 秒）
  const onPickVoiceFile = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const dur = await new Promise((res, rej) => {
        const a = new Audio(URL.createObjectURL(f));
        a.onloadedmetadata = () => res(a.duration);
        a.onerror = rej;
      });
      if (dur > 30.5) {
        toast(`该音频 ${dur.toFixed(0)} 秒，超过 30 秒上限，请裁剪后重试`, 'err');
        return;
      }
    } catch { /* 读不到时长就交给后端判断 */ }
    setVFile(f);
  };

  const doUploadVoice = async () => {
    if (!vFile) return toast('请先选择参考音频', 'err');
    if (!vName.trim()) return toast('请填写音色名称', 'err');
    if (!vText.trim()) return toast('请填写参考音频里的原话（用于对齐音色，很重要）', 'err');
    setVBusy(true);
    try {
      const r = await api.uploadVoice(vFile, vName.trim(), vText.trim());
      const list = await api.listVoices();
      setVoices(list);
      setVoice('voice', r.uri); // 自动选中新音色
      setVoiceModal(false);
      setVFile(null); setVName(''); setVText('');
      toast('音色已创建并选中');
    } catch (e) { toast(e.message, 'err'); }
    setVBusy(false);
  };

  const onPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { const png = await fileToPng(file); setAvatarFile(png); setAvatarChanged(true); }
    catch { toast('图片读取失败', 'err'); }
  };

  const onPickBackground = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return toast('背景只支持 PNG、JPEG 或 WebP', 'err');
    if (file.size > 8 * 1024 * 1024) return toast('背景图片不能超过 8MB', 'err');
    setBackgroundFile(file);
  };

  const addExpression = async () => {
    if (!id || !expressionFile) return;
    setExpressionBusy(true);
    try {
      const saved = await api.uploadExpression(id, expressionName.trim().toLowerCase(), expressionFile);
      setForm((current) => ({ ...current, expression_images: { ...(current.expression_images || {}), [saved.expression]: saved.file } }));
      setExpressionFile(null);
      toast('表情立绘已保存');
    } catch (e) { toast(e.message, 'err'); } finally { setExpressionBusy(false); }
  };

  const fillFromPasted = () => {
    try {
      const card = parseCharacterCardText(pasteText);
      setForm((current) => ({ ...current, ...card }));
      setPasteOpen(false);
      toast('已识别并填入字段，请核对后保存');
    } catch (e) { toast(e.message, 'err'); }
  };

  const save = async () => {
    if (!form.name.trim()) { toast('请填写角色名称', 'err'); return; }
    setSaving(true);
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => {
      if (['adult', 'params', 'expression_images'].includes(k)) return;
      if (k === 'background' && backgroundFile) return;
      if (k === 'raw_data') { if (v) fd.append('raw_data', v); return; }
      if (k === 'tags') fd.append('tags', v);
      else if (k === 'voice') fd.append('voice', v ? JSON.stringify(v) : '');
      else if (k === 'alternate_greetings') fd.append(k, JSON.stringify(v || []));
      else fd.append(k, v);
    });
    fd.append('expression_images', JSON.stringify(form.expression_images || {}));
    // 成人向设定：以前编辑器没有这个字段，每次保存都会把它清空
    fd.append('adult', adultText.trim() ? JSON.stringify({ text: adultText.trim() }) : '');
    // 角色级采样参数：清空则回落到全局设置
    const cleanParams = {};
    for (const [k, v] of Object.entries(params)) {
      if (String(v).trim() !== '' && Number.isFinite(Number(v))) cleanParams[k] = Number(v);
    }
    if (Object.keys(cleanParams).length) fd.append('params', JSON.stringify(cleanParams));
    if (avatarChanged && avatarFile) fd.append('avatar', avatarFile);
    if (backgroundFile) fd.append('background', backgroundFile);
    try {
      const saved = id ? await api.updateCharacter(id, fd) : await api.createCharacter(fd);
      toast(id ? '已保存' : '角色已创建');
      navigate(`/chat/${saved.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  const removeExpression = async (name) => {
    if (!id) return;
    try {
      await api.deleteExpression(id, name);
      setForm((cur) => {
        const next = { ...(cur.expression_images || {}) };
        delete next[name];
        return { ...cur, expression_images: next };
      });
    } catch (e) { toast(e.message, 'err'); }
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
        {!id && (
          <div className="paste-card-box">
            <div className="section-head" style={{ marginBottom: 2 }}>
              <div>
                <div className="section-title" style={{ fontSize: 17 }}>从角色卡 JSON 快速填充</div>
                <div className="field-hint" style={{ marginTop: 4 }}>把网页版 AI 生成的角色卡内容整段粘贴进来，自动识别字段。</div>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => setPasteOpen((v) => !v)}>{pasteOpen ? '收起' : '展开'}</button>
            </div>
            {pasteOpen && <>
              <textarea className="textarea paste-card-input" value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={'粘贴完整 JSON，例如：{ "name": "角色名", "description": "..." }'} />
              <button type="button" className="btn btn-primary" style={{ marginTop: 10 }} disabled={!pasteText.trim()} onClick={fillFromPasted}><Icon name="spark" size={15} /> 识别并填写字段</button>
            </>}
          </div>
        )}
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
      <div className="field"><label>聊天呈现方式</label>
        <select className="select" value={form.chat_mode || 'bubble'} onChange={(e) => set('chat_mode', e.target.value)}>
          <option value="bubble">气泡聊天（适合日常对话）</option>
          <option value="story">剧情对话（对白与动作并存）</option>
          <option value="novel">视觉小说（长段落与场景）</option>
          <option value="immersive">沉浸式双栏（角色封面与剧情对话）</option>
        </select>
        <div className="field-hint">每个角色独立设置；回复不会再按字数自动拆成多条消息。</div>
      </div>
      <div className="field"><label>回复语言</label>
        <select className="select" value={form.reply_language || 'auto'} onChange={(e) => set('reply_language', e.target.value)}>
          <option value="auto">跟随用户与角色自然选择</option>
          <option value="zh">始终简体中文</option>
          <option value="en">始终 English</option>
        </select>
      </div>
      <div className="field"><label>聊天背景</label>
        {form.background && !backgroundFile && <img src={backgroundUrl(form.background)} alt="当前聊天背景" className="editor-background-preview" />}
        {backgroundFile && <div className="field-hint">已选：{backgroundFile.name}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <label className="btn btn-sm" style={{ cursor: 'pointer' }}>选择图片<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={onPickBackground} /></label>
          {(form.background || backgroundFile) && <button type="button" className="btn btn-sm" onClick={() => { set('background', ''); setBackgroundFile(null); }}>清除背景</button>}
        </div>
      </div>
      <label className="field" style={{ flexDirection: 'row', alignItems: 'center' }}><input type="checkbox" checked={!!form.rich_ui} onChange={(e) => set('rich_ui', e.target.checked)} /> 允许状态栏与进度条等沉浸式组件</label>
      <div className="field"><label>角色表情立绘（保存角色后可上传）</label>
        <div className="field-hint">例如 joy、sad、angry；模型可输出 [expression=joy] 切换画面。</div>
        {id && <>
          <div className="expression-thumbs">{Object.entries(form.expression_images || {}).map(([name, file]) => (
            <div key={name}>
              <img src={expressionUrl(file)} alt={name} />
              <span>{name}</span>
              <button type="button" className="btn btn-sm btn-ghost" style={{ fontSize: 11, padding: '2px 6px' }} onClick={() => removeExpression(name)}>删除</button>
            </div>
          ))}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="input" style={{ width: 130 }} value={expressionName} onChange={(e) => setExpressionName(e.target.value)} aria-label="表情名称" />
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => setExpressionFile(e.target.files?.[0] || null)} />
            <button type="button" className="btn btn-sm" disabled={!expressionFile || expressionBusy} onClick={addExpression}>{expressionBusy ? '上传中…' : '上传立绘'}</button>
          </div>
        </>}
      </div>
      <div className="field"><label>开场白</label><textarea className="textarea" value={form.first_mes} onChange={(e) => set('first_mes', e.target.value)} placeholder="（用户进入对话时的第一句话）" /></div>
      <div className="field"><label>备用开场白（每行一条）</label><textarea className="textarea" value={(form.alternate_greetings || []).join('\n')} onChange={(e) => set('alternate_greetings', e.target.value.split('\n').filter(Boolean))} /></div>
      <div className="field"><label>示例对话</label><textarea className="textarea" value={form.mes_example} onChange={(e) => set('mes_example', e.target.value)} placeholder="可选，用于约束语气" /></div>
      <div className="field"><label>角色卡系统提示词</label><textarea className="textarea" value={form.system_prompt || ''} onChange={(e) => set('system_prompt', e.target.value)} placeholder="可选；从酒馆卡导入时会自动填充" /></div>
      <div className="field"><label>历史后的指令</label><textarea className="textarea" value={form.post_history_instructions || ''} onChange={(e) => set('post_history_instructions', e.target.value)} placeholder="可选；用于规定回复风格" /></div>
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
      {form.minor && (
        <div className="field-hint" style={{ color: '#e5484d', marginBottom: 12 }}>
          该角色被标记为未成年：所有成人内容都会被强制关闭，生图也会被拒绝。确认是成年角色请取消勾选。
        </div>
      )}

      {!!form.nsfw && !form.minor && (
        <div className="field">
          <label>成人向设定（仅此角色，可留空）</label>
          <textarea className="textarea" rows={5} value={adultText} onChange={(e) => setAdultText(e.target.value)}
            placeholder={'写在角色卡之外、只对这个角色生效的成人设定。例如：\n偏好：慢热、语言挑逗\n禁止：公开场合\n关系进展：从陌生到亲密按剧情推进'}
          />
          <div className="field-hint">这段会紧跟在全局成人风格之后注入，优先级按「角色卡 &gt; 本段 &gt; 全局风格」处理。留空则只用全局风格与卡片设定。</div>
        </div>
      )}

      <div className="field">
        <label>采样参数（留空则使用全局设置）</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {[
            ['temperature', '温度', '0.1'],
            ['maxTokens', '最大输出', '100'],
            ['presencePenalty', '存在惩罚', '0.1'],
            ['frequencyPenalty', '频率惩罚', '0.1'],
          ].map(([key, label, step]) => (
            <label key={key} style={{ flex: '1 1 120px', minWidth: 110, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--ink-soft)' }}>{label}</span>
              <input className="input" type="number" step={step} value={params[key]}
                onChange={(e) => setParams((p) => ({ ...p, [key]: e.target.value }))} placeholder="默认" />
            </label>
          ))}
        </div>
        <div className="field-hint">长场景建议把「最大输出」调到 4096 以上，否则会被截断（截断时也会自动续写）。</div>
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
        <button className="btn btn-sm" type="button" style={{ marginTop: 8, alignSelf: 'flex-start' }} onClick={() => setVoiceModal(true)}>
          <Icon name="plus" size={14} /> 上传自定义音色（克隆）
        </button>
        <div className="field-hint">用一段 10~30 秒的清晰说话录音，克隆出专属音色</div>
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

      <div className="editor-actions">
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        <button className="btn" onClick={openRaw}>Raw JSON</button>
        <button className="btn" onClick={goBack}>取消</button>
      </div>

      {rawOpen && (
        <Modal title="Raw JSON（原始角色卡）" onClose={() => setRawOpen(false)}>
          <div className="field-hint" style={{ marginBottom: 8 }}>
            直接编辑完整角色卡数据。保存后会写回原始卡片，可用于修改 Mask 暂不认识的字段。
          </div>
          <textarea className="textarea" style={{ minHeight: 320, fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
            value={rawText} onChange={(e) => setRawText(e.target.value)} spellCheck={false} />
          {rawError && <div className="field-hint" style={{ color: 'var(--danger)', marginTop: 6 }}>{rawError}</div>}
          <div className="section-head" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => setRawOpen(false)}>取消</button>
            <button className="btn btn-primary" onClick={applyRaw}><Icon name="spark" size={14} /> 应用到表单</button>
          </div>
        </Modal>
      )}

      {voiceModal && (
        <Modal
          title="上传自定义音色"
          onClose={() => !vBusy && setVoiceModal(false)}
          footer={<>
            <button className="btn" onClick={() => setVoiceModal(false)} disabled={vBusy}>取消</button>
            <button className="btn btn-primary" onClick={doUploadVoice} disabled={vBusy || !vFile}>
              {vBusy ? '创建中…' : '创建音色'}
            </button>
          </>}
        >
          <div className="field">
            <label>参考音频</label>
            <button className="btn btn-sm" type="button" onClick={() => vFileRef.current?.click()} disabled={vBusy}>
              <Icon name="plus" size={14} /> {vFile ? vFile.name : '选择音频文件'}
            </button>
            <input ref={vFileRef} type="file" accept="audio/*" hidden onChange={onPickVoiceFile} />
            <div className="field-hint">≤30 秒、纯人声无伴奏；格式限 wav / mp3 / opus（m4a 需先转换）</div>
          </div>

          <div className="field">
            <label>音色名称</label>
            <input className="input" value={vName} onChange={(e) => setVName(e.target.value)} placeholder="如：我的声音" disabled={vBusy} />
          </div>

          <div className="field">
            <label>参考音频里的原话</label>
            <textarea className="input" rows={3} value={vText} onChange={(e) => setVText(e.target.value)}
              placeholder="把这段音频里说的内容逐字打出来" disabled={vBusy} />
            <div className="field-hint" style={{ color: '#e5484d' }}>
              必须与音频内容逐字一致，否则克隆出的音色会不稳定（合成时好时坏）
            </div>
          </div>
        </Modal>
      )}
      </div>
    </div>
  );
}
