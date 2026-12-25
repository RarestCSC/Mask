import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useUserProfile from '../hooks/useUserProfile.js';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';
import { useTheme } from '../App.jsx';

const DEF = { provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat', temperature: 0.9, maxTokens: 2048, presencePenalty: 0, frequencyPenalty: 0, embProvider: 'openai', embBaseUrl: '', embApiKey: '', embModel: 'text-embedding-3-small', sfApiKey: '', ttsModel: 'FunAudioLLM/CosyVoice2-0.5B', ttsVoice: 'alex', asrModel: 'FunAudioLLM/SenseVoiceSmall', visionModel: 'Qwen/Qwen3-VL-8B-Instruct', imgModel: 'Qwen/Qwen-Image', nsfwImgApiKey: '', nsfwImgBaseUrl: 'https://stablediffusionapi.com/api/v4/dreambooth', nsfwImgModel: 'nsfw', allowNsfwGen: false, replyMaxChars: 300, adultStyle: { enabled: true, intensity: 'explicit', address: '', vocabulary: [], vocabularyMode: 'prefer', instructions: '' }, configuredKeys: {} };

function formatBytes(n) {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function fileToPngDataUrl(file) {  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = 512;
      const cv = document.createElement('canvas');
      cv.width = s; cv.height = s;
      const ctx = cv.getContext('2d');
      const scale = Math.max(s / img.width, s / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
      resolve(cv.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export default function Settings() {
  const navigate = useNavigate();
  const toast = useToast();
  const { profile, update: updateProfile } = useUserProfile();
  const { theme, toggle: toggleTheme } = useTheme();
  const [cfg, setCfg] = useState(DEF);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingEmb, setTestingEmb] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [stats, setStats] = useState(null);
  const [personas, setPersonas] = useState([]);
  const [defaultPersonaId, setDefaultPersonaId] = useState(null);
  const [personaForm, setPersonaForm] = useState(null);
  const fileRef = useRef();

  useEffect(() => {
    api.dataStats().then(setStats).catch(() => {});
    api.listPersonas().then((r) => { setPersonas(r.personas || []); setDefaultPersonaId(r.defaultId); }).catch(() => {});
  }, []);

  const reloadPersonas = () => api.listPersonas()
    .then((r) => { setPersonas(r.personas || []); setDefaultPersonaId(r.defaultId); })
    .catch(() => {});

  const savePersona = async () => {
    if (!personaForm?.name?.trim()) { toast('请填写人设名字', 'err'); return; }
    try {
      if (personaForm.id) await api.updatePersona(personaForm.id, personaForm);
      else await api.createPersona(personaForm);
      setPersonaForm(null);
      reloadPersonas();
      toast('人设已保存');
    } catch (e) { toast(e.message, 'err'); }
  };

  const removePersona = async (p) => {
    if (!confirm(`删除人设「${p.name}」？`)) return;
    try { await api.deletePersona(p.id); reloadPersonas(); } catch (e) { toast(e.message, 'err'); }
  };

  const setDefaultPersona = async (p) => {
    try { await api.updatePersona(p.id, { ...p, is_default: 1 }); reloadPersonas(); } catch (e) { toast(e.message, 'err'); }
  };

  const testModel = async () => {
    setTesting(true); setTestResult(null);
    try {
      const r = await api.testConnection();
      setTestResult({ ok: true, text: `连接成功 ${r.latencyMs}ms · ${r.model}` });
    } catch (e) {
      setTestResult({ ok: false, text: e.message });
    } finally { setTesting(false); }
  };

  const testEmb = async () => {
    setTestingEmb(true); setTestResult(null);
    try {
      const r = await api.testEmbedding();
      setTestResult({ ok: true, text: `向量可用 ${r.latencyMs}ms · ${r.dim} 维` });
    } catch (e) {
      setTestResult({ ok: false, text: e.message });
    } finally { setTestingEmb(false); }
  };

  // 内置表达包：一键填进词库（合并去重），不覆盖用户已经写的内容
  const loadAdultPreset = async () => {
    try {
      const { preset } = await api.adultPreset();
      const cur = adultStyle.vocabulary || [];
      const merged = [...new Set([...cur, ...preset])].slice(0, 200);
      setAdult('vocabulary', merged);
      setAdult('vocabularyMode', 'prefer');
      toast(`已载入 ${preset.length} 条表达偏好，记得保存`);
    } catch (e) { toast(e.message, 'err'); }
  };

  useEffect(() => {
    api.getSettings().then((s) => setCfg((c) => ({
      ...DEF,
      ...s,
      adultStyle: { ...DEF.adultStyle, ...(c.adultStyle || {}), ...(s.adultStyle || {}) },
    }))).catch(() => {});
  }, []);

  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }));
  const onProvider = (p) => setCfg((c) => ({ ...c, provider: p, baseUrl: c.baseUrl || (p === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : 'https://api.deepseek.com/v1') }));

  const save = async () => {
    if (!cfg.apiKey && !cfg.configuredKeys.apiKey) { toast('请填写 API Key', 'err'); return; }
    setSaving(true);
    try {
      const saved = await api.saveSettings(cfg);
      // 成人风格要深合并：DEF.adultStyle 是完整对象，浅合并会被默认值整体覆盖，
      // 导致用户刚填的词库/称呼在保存后从表单里消失（实际曾存库成功但界面显示为空）。
      setCfg((c) => ({
        ...DEF,
        ...saved,
        adultStyle: { ...DEF.adultStyle, ...(c.adultStyle || {}), ...(saved.adultStyle || {}) },
      }));
      toast('设置已保存');
    }
    catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  const embReady = cfg.embApiKey || cfg.configuredKeys.embApiKey || (cfg.embProvider === 'same' && (cfg.apiKey || cfg.configuredKeys.apiKey));
  const adultStyle = cfg.adultStyle || DEF.adultStyle;
  const setAdult = (key, value) => setCfg((c) => ({ ...c, adultStyle: { ...(c.adultStyle || DEF.adultStyle), [key]: value } }));
  return (
    <div className="chat-shell">
      <div className="topbar">
        <div className="topbar-title">设置</div>
        <div className="topbar-spacer" />
      </div>
      <div className="page page-narrow" style={{ paddingTop: 12 }}>
        <div className="section-head"><div><div className="section-title">我的资料</div><div className="section-sub">跨设备同步（保存在本机服务）</div></div></div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18 }}>
          <button
            className="btn btn-icon"
            style={{ width: 72, height: 72, borderRadius: 12, padding: 0, overflow: 'hidden', position: 'relative' }}
            onClick={() => fileRef.current?.click()}
            title="点击更换头像"
          >
            <Avatar avatar={profile.avatar} name={profile.nickname} size={72} />
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.35)', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 12, opacity: 0, transition: 'opacity 0.15s' }} className="avatar-mask">更换</div>
          </button>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try { const dataUrl = await fileToPngDataUrl(file); updateProfile({ avatar: dataUrl }); toast('头像已更新'); }
            catch { toast('图片读取失败', 'err'); }
            e.target.value = '';
          }} />
          <div style={{ flex: 1 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>昵称</label>
              <input
                className="input"
                value={profile.nickname}
                onChange={(e) => updateProfile({ nickname: e.target.value })}
                placeholder="我在聊天中显示的名字"
                maxLength={20}
              />
            </div>
          </div>
        </div>

        <div className="section-head"><div><div className="section-title">外观</div><div className="section-sub">本机与手机端同步</div></div></div>
        <div className="section-head" style={{ justifyContent: 'flex-start', gap: 8 }}>
          <button className={`btn btn-sm ${theme === 'light' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => theme !== 'light' && toggleTheme()}>☀️ 浅色</button>
          <button className={`btn btn-sm ${theme === 'dark' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => theme !== 'dark' && toggleTheme()}>🌙 深色</button>
        </div>

        <div className="section-head"><div><div className="section-title">我的人设（可选）</div><div className="section-sub">角色卡已经写明关系时（比如「你是我的女朋友」）不需要填；这里只是把名字和你自己的设定固定下来</div></div></div>
        <div className="field-hint" style={{ marginBottom: 10 }}>
          不填也不影响：卡片里的 <code>{'{{user}}'}</code> 会自动换成你的昵称「{profile.nickname || '我'}」，角色也知道谁是谁。
        </div>
        {personas.length === 0 && <div className="field-hint" style={{ marginBottom: 10 }}>还没有人设。加一个之后，所有角色都会按这个设定称呼你。</div>}
        {personas.map((p) => (
          <div key={p.id} className="list-item" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div><b>{p.name}</b>{p.id === defaultPersonaId ? <span className="tag" style={{ marginLeft: 8 }}>默认</span> : null}</div>
              {p.pronouns && <div className="field-hint">称呼：{p.pronouns}</div>}
              {p.description && <div className="field-hint" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{p.description.slice(0, 120)}</div>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => setPersonaForm({ ...p })}>编辑</button>
              {p.id !== defaultPersonaId && <button className="btn btn-sm btn-ghost" onClick={() => setDefaultPersona(p)}>设为默认</button>}
              <button className="btn btn-sm btn-ghost" onClick={() => removePersona(p)}>删除</button>
            </div>
          </div>
        ))}
        {personaForm ? (
          <div className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>名字</label>
              <input className="input" value={personaForm.name || ''} onChange={(e) => setPersonaForm({ ...personaForm, name: e.target.value })} placeholder="角色该怎么称呼你" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>称呼 / 代词（可选）</label>
              <input className="input" value={personaForm.pronouns || ''} onChange={(e) => setPersonaForm({ ...personaForm, pronouns: e.target.value })} placeholder="例如：先生 / 老板 / 他" />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>设定（可选）</label>
              <textarea className="textarea" style={{ minHeight: 90 }} value={personaForm.description || ''}
                onChange={(e) => setPersonaForm({ ...personaForm, description: e.target.value })}
                placeholder="身份、外貌、年龄、职业、和角色的关系…这些会被当作既定事实写进提示词" />
            </div>
            <div className="section-head" style={{ justifyContent: 'flex-end', marginBottom: 0 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => setPersonaForm(null)}>取消</button>
              <button className="btn btn-sm btn-primary" onClick={savePersona}>保存</button>
            </div>
          </div>
        ) : (
          <button className="btn btn-sm" style={{ marginBottom: 18 }} onClick={() => setPersonaForm({ name: profile.nickname || '我', description: '', pronouns: '' })}>＋ 新建人设</button>
        )}

        <div className="section-head"><div><div className="section-title">模型设置</div><div className="section-sub">数据均仅保存在本机，不会上传</div></div></div>

        <div className="field"><label>模型服务商</label>
          <select className="select" value={cfg.provider} onChange={(e) => onProvider(e.target.value)}>
            <option value="openai">OpenAI 兼容（OpenAI / DeepSeek / 通义 / 本地等）</option>
            <option value="gemini">Google Gemini</option>
          </select>
        </div>
        <div className="field"><label>API Base URL</label><input className="input" value={cfg.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} placeholder="https://api.deepseek.com/v1" /><div className="field-hint">DeepSeek 填 https://api.deepseek.com/v1；本地如 http://localhost:1234/v1</div></div>
        <div className="field"><label>API Key</label><input className="input" type="password" value={cfg.apiKey} onChange={(e) => set('apiKey', e.target.value)} placeholder={cfg.configuredKeys.apiKey ? '已保存；留空则保持不变' : 'sk-...'} /></div>
        <div className="field"><label>模型名称</label><input className="input" value={cfg.model} onChange={(e) => set('model', e.target.value)} placeholder="deepseek-chat" /></div>
        <div className="field"><label>回复长度上限（字）</label>
          <input className="input" type="number" min="0" max="4000" step="20" value={cfg.replyMaxChars ?? 300}
            onChange={(e) => set('replyMaxChars', parseInt(e.target.value, 10) || 0)} />
          <div className="field-hint">默认 300 字；超出会在句末自动收口（0 = 不限）。300 字在手机上大约两屏，适合有对白的情节。</div>
        </div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: 1, minWidth: 160 }}><label>温度 {cfg.temperature}</label><input type="range" min="0" max="2" step="0.1" value={cfg.temperature} onChange={(e) => set('temperature', parseFloat(e.target.value))} /></div>
          <div className="field" style={{ flex: 1, minWidth: 160 }}><label>最大输出 Token</label><input className="input" type="number" value={cfg.maxTokens} onChange={(e) => set('maxTokens', parseInt(e.target.value) || 2048)} /></div>
        </div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}><label>存在惩罚</label><input className="input" type="number" step="0.1" value={cfg.presencePenalty ?? 0} onChange={(e) => set('presencePenalty', parseFloat(e.target.value) || 0)} /><div className="field-hint">调高可减少复读</div></div>
          <div className="field" style={{ flex: 1, minWidth: 140 }}><label>频率惩罚</label><input className="input" type="number" step="0.1" value={cfg.frequencyPenalty ?? 0} onChange={(e) => set('frequencyPenalty', parseFloat(e.target.value) || 0)} /></div>
        </div>
        <div className="section-head" style={{ justifyContent: 'flex-start', gap: 8, marginTop: 4 }}>
          <button className="btn btn-sm" onClick={testModel} disabled={testing}>{testing ? '测试中…' : '测试对话连接'}</button>
          <button className="btn btn-sm" onClick={testEmb} disabled={testingEmb}>{testingEmb ? '测试中…' : '测试 Embedding'}</button>
          {testResult && <span className="field-hint" style={{ color: testResult.ok ? 'var(--accent-strong)' : 'var(--danger)' }}>{testResult.text}</span>}
        </div>

        <div className="section-title" style={{ fontSize: 19, marginTop: 26, marginBottom: 12 }}>记忆 / 向量（Embedding）</div>
        <div className="field"><label>Embedding 服务商</label>
          <select className="select" value={cfg.embProvider} onChange={(e) => set('embProvider', e.target.value)}>
            <option value="same">与对话模型相同</option>
            <option value="openai">OpenAI 兼容</option>
            <option value="gemini">Gemini</option>
          </select>
          <div className="field-hint">DeepSeek 暂未提供 Embedding API；可配置硅基流动等 OpenAI 兼容的 Embedding 服务。</div>
        </div>
        {cfg.embProvider !== 'same' && (
          <>
            <div className="field"><label>Embedding Base URL</label><input className="input" value={cfg.embBaseUrl} onChange={(e) => set('embBaseUrl', e.target.value)} placeholder="如 https://api.siliconflow.cn/v1" /></div>
            <div className="field"><label>Embedding API Key</label><input className="input" type="password" value={cfg.embApiKey} onChange={(e) => set('embApiKey', e.target.value)} placeholder={cfg.configuredKeys.embApiKey ? '已保存；留空则保持不变' : 'sk-...'} /></div>
            <div className="field"><label>Embedding 模型</label><input className="input" value={cfg.embModel} onChange={(e) => set('embModel', e.target.value)} placeholder="BAAI/bge-large-zh-v1.5" /></div>
          </>
        )}
        <div className="field-hint" style={{ marginBottom: 16 }}>语义检索状态：{embReady ? <b style={{ color: 'var(--accent-strong)' }}>已启用（向量 + 关键词混合）</b> : <b>未启用（仅关键词记忆）</b>}</div>

        <div className="section-title" style={{ fontSize: 19, marginTop: 26, marginBottom: 12 }}>语音 / 图片（硅基流动）</div>
        <div className="field"><label>硅基流动 API Key（语音/识图/生图）</label><input className="input" type="password" value={cfg.sfApiKey} onChange={(e) => set('sfApiKey', e.target.value)} placeholder={cfg.configuredKeys.sfApiKey ? '已保存；留空则保持不变' : 'sk-...（留空则复用 Embedding Key）'} /></div>
        <div className="field"><label>语音合成模型（TTS）</label><input className="input" value={cfg.ttsModel} onChange={(e) => set('ttsModel', e.target.value)} /></div>
        <div className="field"><label>语音识别模型（ASR）</label><input className="input" value={cfg.asrModel} onChange={(e) => set('asrModel', e.target.value)} /></div>
        <div className="field"><label>识图模型（视觉）</label><input className="input" value={cfg.visionModel} onChange={(e) => set('visionModel', e.target.value)} /></div>
        <div className="field"><label>生图模型</label><input className="input" value={cfg.imgModel} onChange={(e) => set('imgModel', e.target.value)} placeholder="Qwen/Qwen-Image" /></div>

        <div className="section-title" style={{ fontSize: 19, marginTop: 26, marginBottom: 12 }}>NSFW 生图（可选）</div>
        <div className="field"><label>无审核生图 API Key（stablediffusionapi.com）</label><input className="input" type="password" value={cfg.nsfwImgApiKey} onChange={(e) => set('nsfwImgApiKey', e.target.value)} placeholder={cfg.configuredKeys.nsfwImgApiKey ? '已保存；留空则保持不变' : '留空则 NSFW 生图不可用'} /></div>
        <div className="field"><label>无审核生图接口地址</label><input className="input" value={cfg.nsfwImgBaseUrl || ''} onChange={(e) => set('nsfwImgBaseUrl', e.target.value)} placeholder="https://stablediffusionapi.com/api/v4/dreambooth" /><div className="field-hint">换成自建 SD-WebUI / ComfyUI 桥时，按 OpenAI 兼容的 /images/generations 协议调用（地址不以 stablediffusionapi.com 时自动切换）。</div></div>
        <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input id="allowNsfwGen" type="checkbox" checked={!!cfg.allowNsfwGen} onChange={(e) => set('allowNsfwGen', e.target.checked)} />
          <label htmlFor="allowNsfwGen" style={{ marginBottom: 0 }}>开启 NSFW 生图（仅对成年角色生效）</label>
        </div>

        <div className="section-title" style={{ fontSize: 19, marginTop: 26, marginBottom: 12 }}>全局 NSFW 风格库</div>
        <div className="field-hint" style={{ lineHeight: 1.6, marginBottom: 10 }}>
          对所有已开启 NSFW 且标记为成年的角色生效。角色卡仍然负责人物设定和明确禁区；这里统一控制成人表达风格，避免每张卡重复填写。
        </div>
        <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input id="adultStyleEnabled" type="checkbox" checked={adultStyle.enabled !== false} onChange={(e) => setAdult('enabled', e.target.checked)} />
          <label htmlFor="adultStyleEnabled" style={{ marginBottom: 0 }}>启用全局成人风格库</label>
        </div>
        <div className="field"><label>成人强度</label>
          <select className="select" value={adultStyle.intensity || 'explicit'} onChange={(e) => setAdult('intensity', e.target.value)}>
            <option value="soft">轻：以情感与暧昧张力为主</option>
            <option value="suggestive">中：有挑逗与身体接触，不写直白性行为</option>
            <option value="explicit">高：直白描写性行为，不省略不跳切</option>
            <option value="unfiltered">极限：完全露骨，允许粗俗词汇与强烈描写</option>
          </select>
          <div className="field-hint">高档位会同时关闭「淡化 / 跳到事后 / 用省略号代替」这类收敛写法，并加入反审查规则。</div>
        </div>
        <div className="field"><label>单次回复字数下限（0 = 关闭）</label>
          <input className="input" type="number" min="0" max="3000" step="20" value={adultStyle.minChars ?? 280}
            onChange={(e) => setAdult('minChars', parseInt(e.target.value, 10) || 0)} />
          <div className="field-hint">实测 DeepSeek 常写两段就自己停。低于这个字数会自动接着写（最多补两次）。普通聊天不受影响。</div>
        </div>
        <div className="field"><label>全局称呼（可选）</label><input className="input" value={adultStyle.address || ''} onChange={(e) => setAdult('address', e.target.value)} placeholder="例如：爸爸（留空则遵循角色卡）" /></div>
        <div className="field"><label>表达偏好词库（每行一条，可留空）</label>
          <textarea
            className="textarea"
            rows={7}
            value={(adultStyle.vocabulary || []).join('\n')}
            onChange={(e) => setAdult('vocabulary', e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))}
            placeholder={'每行填写一条你希望角色自然使用的表达，例如某个称呼、语气词或句式\n留空则不注入任何词库'}
          />
          <div className="field-hint">仅在上方开关打开、且角色已开启 NSFW 时生效。未成年标记角色永不注入。</div>
          <div className="section-head" style={{ justifyContent: 'flex-start', gap: 8, marginTop: 8 }}>
            <button className="btn btn-sm" onClick={loadAdultPreset}>载入内置表达包</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setAdult('vocabulary', [])}>清空</button>
            <span className="field-hint">内置包默认不生效，载入后可以随意删改</span>
          </div>
        </div>
        {adultStyle.vocabulary?.length > 0 && (
          <div className="field"><label>词库使用方式</label>
            <select className="select" value={adultStyle.vocabularyMode || 'prefer'} onChange={(e) => setAdult('vocabularyMode', e.target.value)}>
              <option value="prefer">偏好：按语境自然选用</option>
              <option value="require">要求：主动使用其中若干条</option>
            </select>
          </div>
        )}
        <div className="field"><label>全局成人行为指令</label>
          <textarea className="textarea" rows={5} value={adultStyle.instructions || ''} onChange={(e) => setAdult('instructions', e.target.value)}
            placeholder="留空则使用默认指令：双方均为成年人且自愿，不反复确认，直接写正在发生的事、动作与感官细节。"
          />
          <div className="field-hint">留空不会关闭成人风格，只会回落到默认指令。</div>
        </div>

        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : <><Icon name="check" size={15} /> 保存设置</>}</button>

        <div className="section-title" style={{ fontSize: 19, marginTop: 30, marginBottom: 12 }}>数据</div>
        <div className="field-hint" style={{ lineHeight: 1.6, marginBottom: 10 }}>
          {stats ? `角色 ${stats.characters} · 会话 ${stats.conversations} · 消息 ${stats.messages} · 记忆 ${stats.memories} · 世界书 ${stats.lore}` : '统计加载中…'}
          {stats ? <div style={{ marginTop: 4, opacity: 0.8 }}>数据库 {formatBytes(stats.dbBytes)} · 媒体 {formatBytes(stats.mediaBytes)}</div> : null}
        </div>
        <div className="section-head" style={{ justifyContent: 'flex-start', gap: 8 }}>
          <a className="btn btn-sm" href={api.exportJsonUrl()} download>导出全部数据（JSON）</a>
          <a className="btn btn-sm" href={api.exportDbUrl()} download>下载数据库文件</a>
        </div>
        <div className="field-hint" style={{ marginTop: 8 }}>下载的 mask.db 是完整数据库，替换到同一路径即可还原（先关掉服务）。</div>

        <div className="section-title" style={{ fontSize: 19, marginTop: 30, marginBottom: 12 }}>关于 Mask</div>
        <div className="field-hint" style={{ lineHeight: 1.6 }}>
          本地优先的 AI 角色扮演聊天系统。角色卡、聊天记录、长期记忆全部存储在本机 SQLite 数据库中。
          <div style={{ marginTop: 6, opacity: 0.8 }}>构建版本：{typeof __BUILD_VER__ !== 'undefined' ? __BUILD_VER__ : 'dev'}</div>
        </div>
      </div>
    </div>
  );
}
