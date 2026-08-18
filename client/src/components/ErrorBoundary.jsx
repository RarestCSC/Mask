import React from 'react';

// 顶层错误边界：任何页面渲染期异常都会被捕获，显示一个可恢复的提示页，
// 而不是让整棵 React 树崩溃成“空白页”。用户可一键返回首页重新加载。
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // 便于排查：把错误与组件栈打到控制台
    console.error('[Mask] 渲染异常被 ErrorBoundary 捕获：', error, info?.componentStack);
  }

  handleHome = () => {
    // 直接整页 reload 到首页，确保彻底重置状态
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.search = url.search.includes('desktop=1') ? '?desktop=1' : '';
    window.location.assign(url.toString());
  };

  render() {
    if (this.state.error) {
      return (
        <div className="error-screen">
          <div className="error-card">
            <div className="error-icon">⚠️</div>
            <div className="error-title">页面出现了点小问题</div>
            <div className="error-msg">{this.state.error?.message || String(this.state.error)}</div>
            <button className="btn btn-primary" onClick={this.handleHome}>返回首页</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
