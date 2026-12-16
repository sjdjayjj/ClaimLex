import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useIsDark } from './theme';
import {
  GlassCard,
  GlassTabs,
  type GlassCardProps,
  type GlassTabOption,
  type GlassTabsProps,
} from '../components/liquid-glass';

/**
 * ClaimLex Liquid Glass 包装层：把上游玻璃组件的默认参数
 * 固定为本项目设计系统（深浅双主题统一磨砂，accent #3563e8），
 * 业务代码只用 Panel / PrimaryButton / GhostButton / Tabs。
 */

export type PanelProps = GlassCardProps;

/**
 * 玻璃面板。tint 0.30 / blur 8 / saturation 1.15（统一磨砂底，无极光可饱和） / tintColor #1b2a4d，边缘镜面线 borderAlpha 0.55，
 * 默认 rounded-3xl（className 带 rounded-* 时以调用方为准）。
 * 额外带 Tailwind 3 可生成的 fallback 类：上游 fallback 用的是
 * Tailwind 4 变量简写（bg-white/(--glass-card-tint) 等），
 * 本项目 Tailwind 3.3 不生成，靠这里保证首帧与无 WebGL2 时的材质；
 * 玻璃绘制就绪后上游以 !important 透明化宿主，不受影响。
 */
export function Panel({
  children,
  className = '',
  tint = 0.30,
  blur = 8,
  optics,
  ...rest
}: PanelProps) {
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : 'rounded-3xl';
  const dark = useIsDark();
  // 双主题 optics：深色蓝调磨砂 / 浅色近白磨砂，边缘线随主题反转
  const themeOptics = dark
    ? { saturation: 1.15, tintColor: '#1b2a4d', borderColor: '#c4daff', borderAlpha: 0.55, outlineColor: '#a5c4ff', outlineAlpha: 0.28 }
    : { saturation: 1.05, tintColor: '#ffffff', borderColor: '#ffffff', borderAlpha: 0.85, outlineColor: '#7d9cc9', outlineAlpha: 0.35 };
  return (
    <GlassCard
      tint={dark ? tint : Math.max(tint, 0.42)}
      blur={blur}
      optics={{ ...themeOptics, ...optics }}
      className={`lg-panel ${corners} border border-white/20 bg-[#17223c] text-slate-100 shadow-[0_24px_60px_rgba(2,6,18,0.5)] ${className}`}
      {...rest}
    >
      {children}
    </GlassCard>
  );
}

type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 px-4 text-[13px] [&_svg]:size-3.5',
  md: 'h-10 gap-2 px-5 text-sm [&_svg]:size-4',
  lg: 'h-12 gap-2 px-6 text-[15px] [&_svg]:size-[18px]',
  xl: 'h-16 gap-2.5 px-8 text-lg [&_svg]:size-5',
};

const buttonBase =
  'relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full font-semibold whitespace-nowrap select-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#3291FF] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 [&_svg]:shrink-0';

export type PrimaryButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: ButtonSize;
  children?: ReactNode;
};

/**
 * 主操作按钮：静态 accent 纯色胶囊 + 描边镜面高光。
 * 不用真折射 GlassButton：其画布在弹窗粘性栏滚动/主题切换后会错位，
 * 浅色下蓝色填充溢出缺角、文字被裁（2026-12-16 用户截图）。
 * 静态填充形状完整、零实时渲染，双主题一致。
 */
export function PrimaryButton({ children, className = '', size = 'md', type = 'button', ...rest }: PrimaryButtonProps) {
  return (
    <button
      type={type}
      className={`${buttonBase} ${buttonSizes[size]} lg-primary-glass border border-white/30 bg-[#2f56c4] text-white shadow-[0_12px_32px_rgba(53,99,232,0.5)] hover:bg-[#3563e8] active:bg-[#274aa8] ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export type GhostButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: ButtonSize;
  children?: ReactNode;
};

/** 次级按钮：静态磨砂胶囊（同理不用真折射画布）。 */
export function GhostButton({ children, className = '', size = 'md', type = 'button', ...rest }: GhostButtonProps) {
  return (
    <button type={type} className={`${buttonBase} ${buttonSizes[size]} lg-ghost-static ${className}`} {...rest}>
      {children}
    </button>
  );
}

export type TabsProps<T extends string> = GlassTabsProps<T>;

/** 分段选择：选中透镜为 accent 色，默认 lg 尺寸。 */
export function Tabs<T extends string>({
  highlightClassName = 'bg-[#3563e8]',
  size = 'lg',
  ...rest
}: TabsProps<T>) {
  return <GlassTabs<T> highlightClassName={highlightClassName} size={size} {...rest} />;
}

export type { GlassTabOption };
