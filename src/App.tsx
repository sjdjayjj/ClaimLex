import React, { Suspense, useState } from 'react';
import { LoginGate } from './ui/LoginGate';
// 反馈宿主（官方 Dialog/Toast）懒加载，不进首屏包
const FeedbackHost = React.lazy(() =>
  import('./ui/feedback-host').then((m) => ({ default: m.FeedbackHost })),
);
import { getSession, logout, ClaimlexSession } from './services/authService';
import { clearLLMConfigForCurrentUser } from './services/llmService';

// 主界面懒加载（2026-12-16 性能）：未登录首屏只下登录门 + 玻璃引擎，
// AgentUI 及其业务代码登录后才下载；pdfjs/xlsx/LLM 弹窗再下一层按需加载。
const AgentUI = React.lazy(() =>
  import('./ui/AgentUI').then((m) => ({ default: m.AgentUI })),
);

// 加载骨架与真实布局同容器同材质（hero + 步骤卡），载入完成时无闪变/跳动
function AgentLoading() {
  return (
    <div className="lg-skeleton min-h-screen p-3 sm:p-6 lg:p-8" role="status" aria-label="正在载入清算主控台">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="lg-skeleton-block rounded-3xl border border-white/15 p-4 sm:p-8">
          <div className="flex flex-wrap gap-2.5">
            <span className="h-6 w-44 rounded-full bg-white/10" />
            <span className="h-6 w-40 rounded-full bg-white/10" />
            <span className="h-6 w-36 rounded-full bg-white/10" />
          </div>
          <div className="mt-5 space-y-3">
            <div className="h-8 w-3/4 max-w-xl rounded-lg bg-white/10" />
            <div className="h-8 w-1/2 max-w-md rounded-lg bg-white/10" />
            <div className="h-4 w-full max-w-3xl rounded bg-white/5" />
            <div className="h-4 w-2/3 max-w-2xl rounded bg-white/5" />
          </div>
          <div className="mt-6 flex items-center gap-3 border-t border-white/10 pt-4">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-300/30 border-t-blue-300" aria-hidden />
            <span className="text-sm text-slate-300">正在载入清算主控台…</span>
          </div>
        </div>
        <div className="lg-skeleton-block rounded-3xl border border-white/15 p-4 sm:p-6">
          <div className="h-6 w-64 rounded-lg bg-white/10" />
          <div className="mt-4 h-40 rounded-2xl border border-dashed border-white/15 bg-white/5" />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<ClaimlexSession | null>(() => getSession());

  // 未登录：仅渲染登录门，不加载任何业务内容
  if (!session) {
    return (
      <div className="lg-app lg-root relative min-h-[100dvh] pb-safe text-slate-100">
        <Suspense fallback={null}><FeedbackHost /></Suspense>
        <div className="relative z-[1]">
          <LoginGate onLogin={setSession} />
        </div>
      </div>
    );
  }

  return (
    <div className="lg-app lg-root relative min-h-[100dvh] pb-safe text-slate-100">
      <Suspense fallback={null}><FeedbackHost /></Suspense>
      <div className="relative z-[1]">
        <Suspense fallback={<AgentLoading />}>
          <AgentUI
            sessionUsername={session.username}
            onLogout={() => {
              clearLLMConfigForCurrentUser();
              logout();
              setSession(null);
            }}
          />
        </Suspense>
      </div>
    </div>
  );
}
