import React, { Suspense, useState } from 'react';
import { LoginGate } from './ui/LoginGate';
import { getSession, logout, ClaimlexSession } from './services/authService';
import { clearLLMConfigForCurrentUser } from './services/llmService';

// 主界面懒加载（2026-12-16 性能）：未登录首屏只下登录门 + 玻璃引擎，
// AgentUI 及其业务代码登录后才下载；pdfjs/xlsx/LLM 弹窗再下一层按需加载。
const AgentUI = React.lazy(() =>
  import('./ui/AgentUI').then((m) => ({ default: m.AgentUI })),
);

function AgentLoading() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center" role="status" aria-label="正在载入">
      <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-[rgba(27,42,77,0.35)] px-5 py-4 text-sm text-slate-200 shadow-[0_24px_60px_rgba(2,6,18,0.5)] backdrop-blur-[12px]">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-300/30 border-t-blue-300" aria-hidden />
        正在载入清算主控台…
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
        <div className="lg-aurora" aria-hidden="true" />
        <div className="relative z-[1]">
          <LoginGate onLogin={setSession} />
        </div>
      </div>
    );
  }

  return (
    <div className="lg-app lg-root relative min-h-[100dvh] pb-safe text-slate-100">
      <div className="lg-aurora" aria-hidden="true" />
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
