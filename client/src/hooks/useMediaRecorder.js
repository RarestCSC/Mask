import { useCallback, useRef, useState } from 'react';

// 录音 hook：start() 开始录音，stop() 停止并返回 { blob, dur }，兼容 Chrome(webm)/Safari(mp4)
export default function useMediaRecorder() {
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const startRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState(null);

  const stop = useCallback(() => {
    return new Promise((resolve, reject) => {
      const rec = recorderRef.current;
      if (!rec) return reject(new Error('未在录音'));
      const dur = (Date.now() - startRef.current) / 1000;
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        chunksRef.current = [];
        if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
        setRecording(false);
        resolve({ blob, dur });
      };
      rec.stop();
    });
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('当前环境无法访问麦克风：手机端浏览器需通过 HTTPS 安全连接访问，请改用桌面端或配置 HTTPS');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4'
        : '';
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.start();
      recorderRef.current = rec;
      startRef.current = Date.now();
      setRecording(true);
    } catch (e) {
      const msg = e && e.name === 'NotAllowedError'
        ? '麦克风权限被拒绝，请在浏览器设置中允许访问麦克风'
        : (e && e.message);
      setError('无法访问麦克风：' + msg);
    }
  }, []);

  return { recording, error, start, stop };
}
