import React, { useState } from 'react';
import { AgentUI } from './ui/AgentUI';
import { LoginGate } from './ui/LoginGate';
import { getSession, logout, ClaimlexSession } from './services/authService';
import { clearLLMConfigForCurrentUser } from './services/llmService';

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
      <AgentUI
        sessionUsername={session.username}
        onLogout={() => {
          clearLLMConfigForCurrentUser();
          logout();
          setSession(null);
        }}
      />
      </div>
    </div>
  );
}
