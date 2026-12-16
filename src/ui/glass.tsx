import type { ReactNode } from 'react';
import { useIsDark } from './theme';
import {
  GlassButton,
  GlassCard,
  GlassTabs,
  type GlassButtonProps,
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

export type PrimaryButtonProps = Omit<GlassButtonProps, 'material'> & {
  children?: ReactNode;
};

/** 主操作按钮：accent 染色的 tinted 玻璃。 */
export function PrimaryButton({ children, className = '', ...rest }: PrimaryButtonProps) {
  return (
    <GlassButton material="tinted" className={`lg-primary-glass border border-white/30 bg-[#2f56c4] text-white shadow-[0_12px_32px_rgba(53,99,232,0.5)] ${className}`} {...rest}>
      {children}
    </GlassButton>
  );
}

export type GhostButtonProps = Omit<GlassButtonProps, 'material'> & {
  children?: ReactNode;
};

/** 次级按钮：clear 玻璃，透出统一磨砂底。 */
export function GhostButton({ children, className = '', ...rest }: GhostButtonProps) {
  return (
    <GlassButton material="clear" className={className} {...rest}>
      {children}
    </GlassButton>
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
