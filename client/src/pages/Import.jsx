import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useGoBack from '../hooks/useGoBack.js';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import { parseCharacterCardText } from '../card.js';

function download(url) { const a = document.createElement('a'); a.href = url; a.click(); }

export default function Import() {
  const navigate = useNavigate();
  const goBack = useGoBack('/characters');
  const toast = useToast();
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [drag, setDrag] = useState(false);
  const [chars, setChars] = useState([]);
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState('');
  const fileRef = useRef();

  const loadChars = () => api.listCharacters().then(setChars).catch(() => {});
  // 必须用花括号包一层：loadChars 返回的是 Promise，而 useEffect 会把返回值
  // 当作清理函数，组件卸载时 React 会调用它 → "destroy is not a function"，
  // 进而被 ErrorBoundary 捕获成整页报错。
  useEffect(() => { loadChars(); }, []);

  const onFiles = (list) => setFiles([...list]);
  const submit = async () => {
    if (!files.length) return;
    setBusy(true); setResult(null);
    try {
      const r = await api.importCards(files);
      setResult(r);
      toast(`成功导入 ${r.created.length} 个角色`);
      if (r.needAI?.length) toast(`${r.needAI.length} 个文件需要 AI 整理`, 'err');
      loadChars();
      setFiles([]);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  // 无法自动识别的文本 → 交给 AI 整理（规格要求：不直接报错）
  const organizeWithAI = async (item) => {
    setBusy(true);
    try {
      const r = await api.aiExtract(item.text, `请把这个文件整理成角色卡。原文件名：${item.file}`);
      const saved = await api.aiInstant(r.raw);
      toast(`已用 AI 整理并导入「${saved.name}」`);
      loadChars();
      setResult((cur) => cur ? { ...cur, needAI: cur.needAI.filter((x) => x.file !== item.file) } : cur);
      navigate(`/chat/${saved.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const recognizePasted = () => {
    try {
      const card = parseCharacterCardText(pasted);
      setPasteError('');
      navigate('/editor', { state: { card } });
    } catch (e) { setPasteError(e.message); }
  };

  return (
    <div className="chat-shell">
      <div className="topbar">
        <button className="btn btn-icon btn-ghost" onClick={goBack}><Icon name="back" size={22} /></button>
        <div className="topbar-title">导入 / 导出</div>
        <div className="topbar-spacer" />
      </div>
      <div className="page page-narrow" style={{ paddingTop: 12 }}>

      <div className="section-sub" style={{ marginBottom: 14 }}>兼容 SillyTavern / TavernAI V1、V2（PNG 与 JSON）</div>

      <div className="paste-card-box">
        <div className="section-title" style={{ fontSize: 18 }}>直接粘贴角色卡 JSON</div>
        <div className="field-hint" style={{ margin: '6px 0 10px' }}>适合 iPhone：从网页版 AI 复制完整 JSON，粘贴后识别，不需要先创建文件。</div>
        <textarea className="textarea paste-card-input" value={pasted} onChange={(e) => { setPasted(e.target.value); setPasteError(''); }} placeholder={'粘贴这里，例如：{ "name": "夜刃", "description": "..." }'} />
        {pasteError && <div className="field-hint" style={{ color: 'var(--danger)', marginTop: 6 }}>{pasteError}</div>}
        <button className="btn btn-primary" style={{ marginTop: 10 }} onClick={recognizePasted}><Icon name="spark" size={15} /> 识别并填写角色</button>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
        style={{ border: `1.5px dashed ${drag ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 18, padding: '34px 20px', textAlign: 'center', background: 'var(--surface)', transition: 'border-color .2s' }}
      >
        <div style={{ fontSize: 38, marginBottom: 10 }}>🗂️</div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>拖入角色卡，或点击选择</div>
        <div className="field-hint">支持 PNG / JSON / YAML / Markdown / TXT，可一次选择多个</div>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => onFiles(e.target.files)} />
        <button className="btn btn-primary" style={{ marginTop: 14 }} onClick={() => fileRef.current?.click()}><Icon name="import" size={15} /> 选择文件</button>
      </div>

      {files.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div className="field-hint" style={{ marginBottom: 8 }}>已选 {files.length} 个文件：</div>
          {[...files].map((f, i) => <div key={i} className="list-item" style={{ marginBottom: 6 }}>{f.name}</div>)}
          <button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? '导入中…' : '开始导入'}</button>
        </div>
      )}

      {result && (
        <div style={{ marginTop: 18 }}>
          {result.created.length > 0 && <div className="field-hint">已导入：{result.created.map((c) => c.name).join('、')}</div>}
          {result.errors?.length > 0 && <div className="field-hint" style={{ color: 'var(--danger)' }}>{result.errors.length} 个文件失败（{result.errors.map((e) => e.file).join('、')}）</div>}
          {result.needAI?.length > 0 && (
            <div className="paste-card-box" style={{ marginTop: 12 }}>
              <div className="section-title" style={{ fontSize: 16 }}>这些文件没能自动识别</div>
              <div className="field-hint" style={{ marginTop: 4 }}>
                可以让 AI 读取内容并整理成角色卡，不会丢失原文。
              </div>
              {result.needAI.map((item) => (
                <div key={item.file} className="list-item" style={{ marginTop: 10 }}>
                  <div style={{ flex: 1 }}>
                    <b>{item.file}</b>
                    <div className="field-hint">{item.reason} · {item.size} 字符</div>
                  </div>
                  <button className="btn btn-sm" disabled={busy} onClick={() => organizeWithAI(item)}>
                    <Icon name="spark" size={14} /> 让 AI 整理
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="section-title" style={{ fontSize: 20, marginTop: 34, marginBottom: 12 }}>导出已有角色</div>
      {chars.length === 0 ? <div className="empty"><div className="empty-icon">📭</div><div>暂无角色</div></div> : (
        chars.map((c) => (
          <div key={c.id} className="list-item">
            <Avatar avatar={c.avatar} name={c.name} size={40} />
            <div style={{ flex: 1 }}><b>{c.name}</b><div className="field-hint">{c.tags?.join(' · ') || '无标签'}</div></div>
            <button className="btn btn-sm" onClick={() => download(api.exportJsonUrl(c.id))}><Icon name="download" size={14} /> JSON</button>
            <button className="btn btn-sm" onClick={() => download(api.exportPngUrl(c.id))}><Icon name="download" size={14} /> PNG</button>
            <button className="btn btn-sm btn-ghost" onClick={() => download(api.exportMdUrl(c.id))}>MD</button>
            <button className="btn btn-sm btn-ghost" onClick={() => download(api.exportTxtUrl(c.id))}>TXT</button>
          </div>
        ))
      )}
      </div>
    </div>
  );
}
