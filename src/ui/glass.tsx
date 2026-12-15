import type { ReactNode } from 'react';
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
 * 固定为本项目设计系统（深色单主题，accent #3563e8），
 * 业务代码只用 Panel / PrimaryButton / GhostButton / Tabs。
 */

export type PanelProps = GlassCardProps;

/**
 * 玻璃面板。tint 0.42 / blur 6 / saturation 1.9 / tintColor #171f35，
 * 默认 rounded-3xl（className 带 rounded-* 时以调用方为准）。
 * 额外带 Tailwind 3 可生成的 fallback 类：上游 fallback 用的是
 * Tailwind 4 变量简写（bg-white/(--glass-card-tint) 等），
 * 本项目 Tailwind 3.3 不生成，靠这里保证首帧与无 WebGL2 时的材质；
 * 玻璃绘制就绪后上游以 !important 透明化宿主，不受影响。
 */
export function Panel({
  children,
  className = '',
  tint = 0.42,
  blur = 6,
  optics,
  ...rest
}: PanelProps) {
  const corners = /(^|\s)!?rounded-/.test(className) ? '' : 'rounded-3xl';
  return (
    <GlassCard
      tint={tint}
      blur={blur}
      optics={{ saturation: 1.9, tintColor: '#171f35', ...optics }}
      className={`${corners} border border-white/10 bg-[rgba(23,31,53,0.42)] text-slate-100 backdrop-blur-[6px] backdrop-saturate-[1.9] ${className}`}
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
    <GlassButton material="tinted" className={`bg-[#3563e8] text-white ${className}`} {...rest}>
      {children}
    </GlassButton>
  );
}

export type GhostButtonProps = Omit<GlassButtonProps, 'material'> & {
  children?: ReactNode;
};

/** 次级按钮：clear 玻璃，透出背景氛围。 */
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
