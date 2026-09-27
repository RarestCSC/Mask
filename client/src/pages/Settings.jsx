import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import useUserProfile from '../hooks/useUserProfile.js';
import Avatar from '../components/Avatar.jsx';
import Icon from '../components/Icons.jsx';

const DEF = { provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat', temperature: 0.9, maxTokens: 2048, embProvider: 'openai', embBaseUrl: '', embApiKey: '', embModel: 'text-embedding-3-small', sfApiKey: '', ttsModel: 'FunAudioLLM/CosyVoice2-0.5B', ttsVoice: 'alex', asrModel: 'FunAudioLLM/SenseVoiceSmall', visionModel: 'Qwen/Qwen3-VL-8B-Instruct', imgModel: 'Qwen/Qwen-Image', nsfwImgApiKey: '', nsfwImgModel: 'nsfw', allowNsfwGen: false, configuredKeys: {} };

function fileToPngDataUrl(file) {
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
  const [cfg, setCfg] = useState(DEF);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef();

  useEffect(() => { api.getSettings().then((s) => setCfg({ ...DEF, ...s })).catch(() => {}); }, []);

  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }));
  const onProvider = (p) => setCfg((c) => ({ ...c, provider: p, baseUrl: c.baseUrl || (p === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : 'https://api.deepseek.com/v1') }));

  const save = async () => {
    if (!cfg.apiKey && !cfg.configuredKeys.apiKey) { toast('请填写 API Key', 'err'); return; }
    setSaving(true);
    try { const saved = await api.saveSettings(cfg); setCfg({ ...DEF, ...saved }); toast('设置已保存'); }
    catch (e) { toast(e.message, 'err'); } finally { setSaving(false); }
  };

  const embReady = cfg.embApiKey || cfg.configuredKeys.embApiKey || (cfg.embProvider === 'same' && (cfg.apiKey || cfg.configuredKeys.apiKey));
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
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: 1, minWidth: 160 }}><label>温度 {cfg.temperature}</label><input type="range" min="0" max="2" step="0.1" value={cfg.temperature} onChange={(e) => set('temperature', parseFloat(e.target.value))} /></div>
          <div className="field" style={{ flex: 1, minWidth: 160 }}><label>最大输出 Token</label><input className="input" type="number" value={cfg.maxTokens} onChange={(e) => set('maxTokens', parseInt(e.target.value) || 2048)} /></div>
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
        <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <input id="allowNsfwGen" type="checkbox" checked={!!cfg.allowNsfwGen} onChange={(e) => set('allowNsfwGen', e.target.checked)} />
          <label htmlFor="allowNsfwGen" style={{ marginBottom: 0 }}>开启 NSFW 生图（仅对成年角色生效）</label>
        </div>

        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? '保存中…' : <><Icon name="check" size={15} /> 保存设置</>}</button>

        <div className="section-title" style={{ fontSize: 19, marginTop: 30, marginBottom: 12 }}>关于 Mask</div>
        <div className="field-hint" style={{ lineHeight: 1.6 }}>
          本地优先的 AI 角色扮演聊天系统。角色卡、聊天记录、长期记忆全部存储在本机 SQLite 数据库中。
          <div style={{ marginTop: 6, opacity: 0.8 }}>构建版本：{typeof __BUILD_VER__ !== 'undefined' ? __BUILD_VER__ : 'dev'}</div>
        </div>
      </div>
    </div>
  );
}
