import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

// 安全的“返回”逻辑：
// - 若应用内还有历史记录（history.state.idx > 0），使用 navigate(-1) 正常回退；
// - 否则（例如直接打开本页、或整页刷新后历史被重置）navigate(-1) 会无效或离开应用，
//   此时回退到 fallback 路由，避免出现“空白页”。
export default function useGoBack(fallback = '/') {
  const navigate = useNavigate();
  return useCallback(() => {
    const idx = window.history.state?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback);
  }, [navigate, fallback]);
}
