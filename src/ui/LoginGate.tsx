import React, { useState } from 'react';
// Phosphor 按图标导入（dist/csr/*）：只进用到的图标，且可随懒加载 chunk 拆分
import { Lock } from '@phosphor-icons/react/dist/csr/Lock';
import { CircleNotch as Loader2 } from '@phosphor-icons/react/dist/csr/CircleNotch';
import { WarningCircle as AlertCircle } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Scales as Scale } from '@phosphor-icons/react/dist/csr/Scales';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { login, ClaimlexSession } from '../services/authService';
import { Panel, PrimaryButton } from './glass';
import { GlassInput } from '../components/liquid-glass';

interface LoginGateProps {
  onLogin: (session: ClaimlexSession) => void;
}

/**
 * 站点访问登录门：未登录时不渲染任何业务内容
 */
export const LoginGate: React.FC<LoginGateProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const session = await login(username, password);
      onLogin(session);
    } catch (err: any) {
      setError(err.message || '登录失败，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="lg-root min-h-[100dvh] flex items-start sm:items-center justify-center p-4 py-8 sm:py-4 relative overflow-x-hidden">
      {/* 背景光斑 */}
      <div className="absolute -top-32 -right-32 w-[28rem] h-[28rem] bg-blue-500/30 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -left-32 w-[28rem] h-[28rem] bg-violet-500/25 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-md">
        <div className="text-center mb-6 sm:mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-blue-400/15 border border-blue-300/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_28px_rgba(53,99,232,0.35)] backdrop-blur-md mb-4">
            <Scale className="w-9 h-9 text-blue-400" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            金融借贷纠纷智能裁判与债权清算助理
          </h1>
          <p className="mt-2 text-sm text-slate-400 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            涉案文书涉密，请先完成身份验证
          </p>
        </div>

        <Panel tint={0.24} blur={10} className="p-6 sm:p-8">
        <form onSubmit={handleSubmit} className="space-y-5 text-slate-100">
          <div>
            <label htmlFor="login-username" className="block text-xs font-semibold text-slate-300 mb-1.5">
              用户名
            </label>
            <GlassInput
              id="login-username"
              type="text"
              autoComplete="username"
              size="lg"
              material="tinted"
              clearable={false}
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="请输入用户名"
              className="w-full bg-[rgba(51,80,156,0.38)] text-white"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-semibold text-slate-300 mb-1.5">
              密码
            </label>
            <GlassInput
              id="login-password"
              type="password"
              autoComplete="current-password"
              size="lg"
              material="tinted"
              clearable={false}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="请输入密码"
              className="w-full bg-[rgba(51,80,156,0.38)] text-white"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-950/40 border border-red-800/60 text-red-200 text-xs leading-relaxed flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <PrimaryButton type="submit" size="lg" disabled={isSubmitting} className="w-full font-semibold">
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                正在验证身份...
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                登录系统
              </>
            )}
          </PrimaryButton>

          <p className="text-[11px] leading-relaxed text-slate-500 text-center">
            本系统仅供授权人员使用，所有上传文书仅用于债权清算测算
          </p>
        </form>
        </Panel>
      </div>
    </div>
  );
};
