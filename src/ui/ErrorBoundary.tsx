import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * 顶层错误边界：任何未捕获的渲染异常都落到可操作的错误页，避免整站白屏。
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ClaimLex] 界面渲染异常:', error, info?.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center">
          <h1 className="text-lg font-semibold text-slate-100">界面出现了未处理的异常</h1>
          <p className="mt-2 text-sm text-slate-400">
            数据不会因此丢失，可先刷新页面重试；若反复出现，请把下方错误信息反馈给管理员。
          </p>
          <pre className="mt-4 max-h-48 overflow-auto rounded-lg bg-slate-950 p-3 text-left text-xs text-red-300 whitespace-pre-wrap break-all">
            {error.message || String(error)}
          </pre>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-500"
          >
            重新加载页面
          </button>
        </div>
      </div>
    );
  }
}
