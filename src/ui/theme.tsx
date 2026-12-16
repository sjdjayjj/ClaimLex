import { useEffect, useState } from 'react';
import { Sun } from '@phosphor-icons/react/dist/csr/Sun';
import { Moon } from '@phosphor-icons/react/dist/csr/Moon';
import { Monitor } from '@phosphor-icons/react/dist/csr/Monitor';

/**
 * 深浅主题（参考 GlucoFit）：system → light → dark 三态循环，
 * 持久化于 localStorage（claimlex-theme），首次跟随系统。
 * index.html 内联脚本在首帧前定好 html.dark/light 类，无闪烁；
 * 本模块负责切换、系统偏好监听与玻璃引擎快照重拍。
 */

export type ThemeMode = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'claimlex-theme';
const BG = { dark: '#0c1322', light: '#e6ebf3' } as const;

export function storedMode(): ThemeMode {
  try {
    const t = localStorage.getItem(STORAGE_KEY);
    if (t === 'light' || t === 'dark' || t === 'system') return t;
  } catch {
    /* 隐私模式等 localStorage 不可用时按 system */
  }
  return 'system';
}

function resolveDark(mode: ThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyTheme(mode: ThemeMode) {
  const dark = resolveDark(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.classList.toggle('light', !dark);
  root.style.backgroundColor = dark ? BG.dark : BG.light;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? BG.dark : BG.light);
  // 玻璃引擎只在 resize/主题变化时重拍 DOM 快照：派发 resize 触发重拍，
  // 否则真折射表面会继续采样旧主题的底色（同弹窗关闭残影解法）。
  requestAnimationFrame(() =>
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))),
  );
}

/** 当前是否深色（监听 html 类变化，供真折射组件切换 optics）。 */
export function useIsDark(): boolean {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  useEffect(() => {
    const root = document.documentElement;
    const update = () => setDark(root.classList.contains('dark'));
    update();
    const ob = new MutationObserver(update);
    ob.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => ob.disconnect();
  }, []);
  return dark;
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const [mode, setMode] = useState<ThemeMode>(() => storedMode());

  // system 模式下跟随操作系统偏好实时变化
  useEffect(() => {
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => applyTheme('system');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [mode]);

  const cycle = () => {
    const next: ThemeMode = mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system';
    setMode(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* 存不下也先切换本次 */
    }
    applyTheme(next);
  };

  const label = `主题：${mode === 'system' ? '跟随系统' : mode === 'light' ? '浅色' : '深色'}（点击切换）`;
  const Icon = mode === 'light' ? Sun : mode === 'dark' ? Moon : Monitor;

  return (
    <button
      type="button"
      onClick={cycle}
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center w-10 h-10 rounded-xl border bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border-slate-700/60 shadow-lg transition-all ${className}`}
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}
