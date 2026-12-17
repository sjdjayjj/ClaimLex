import React, { Suspense } from 'react';

/**
 * 官方 liquidglass Switch/Checkbox/RangeSlider 的懒加载包装。
 * 官方三件自带 plain WebGL2 渲染器（controls/glass/runtime.ts，
 * 由 three.js 移植为零依赖实现，registry 依赖只有 @ui-sdk beta，
 * 不需要 three 包）。渲染器代码动态 import 分包：不进首屏入口，
 * 含开关/复选/滑杆的弹窗或表格渲染时才加载。
 * 无 WebGL2 时官方控件只有 canvas 绘制、会不可见，退回原静态控件
 * （同尺寸同行为），保证任何浏览器都可见可用。
 */
const LazySwitch = React.lazy(() =>
  import('../components/liquid-glass/controls/Switch').then((m) => ({ default: m.Switch })),
);
const LazyCheckbox = React.lazy(() =>
  import('../components/liquid-glass/controls/Checkbox').then((m) => ({ default: m.Checkbox })),
);
const LazyRangeSlider = React.lazy(() =>
  import('../components/liquid-glass/controls/RangeSlider').then((m) => ({ default: m.RangeSlider })),
);

let webgl2: boolean | null = null;
function hasWebGL2(): boolean {
  if (webgl2 === null) {
    try {
      webgl2 = !!document.createElement('canvas').getContext('webgl2');
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}

export function GlassSwitch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title?: string;
}) {
  if (!hasWebGL2()) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        title={props.title}
        onClick={() => props.onChange(!props.checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] ${props.checked ? 'bg-blue-600' : 'bg-slate-700'}`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${props.checked ? 'translate-x-6' : 'translate-x-1'}`}
        />
      </button>
    );
  }
  return (
    <span title={props.title} className="inline-flex items-center py-2.5 -my-2.5 shrink-0">
      <Suspense
        fallback={
          <span
            aria-hidden
            className={`inline-block h-[22px] w-[50px] rounded-full ${props.checked ? 'bg-blue-600' : 'bg-slate-700'}`}
          />
        }
      >
        <LazySwitch checked={props.checked} onChange={props.onChange} label="" size="sm" />
      </Suspense>
    </span>
  );
}

export function GlassCheckbox(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  color?: string;
  title?: string;
}) {
  if (!hasWebGL2()) {
    return (
      <input
        type="checkbox"
        title={props.title}
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 rounded border-slate-700 bg-slate-900 text-blue-600 cursor-pointer"
      />
    );
  }
  return (
    <span title={props.title} className="inline-flex items-center justify-center p-[13px] -m-[13px] shrink-0">
      <Suspense
        fallback={
          <span
            aria-hidden
            className={`inline-block h-[18px] w-[18px] rounded-[5px] border ${props.checked ? 'bg-blue-600 border-blue-600' : 'bg-slate-900 border-slate-700'}`}
          />
        }
      >
        <LazyCheckbox checked={props.checked} onChange={props.onChange} label="" size="sm" color={props.color} />
      </Suspense>
    </span>
  );
}

export function GlassRangeSlider(props: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step: number;
  label: string;
}) {
  if (!hasWebGL2()) {
    return (
      <input
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
      />
    );
  }
  return (
    <div className="lg-glass-slider">
      <Suspense fallback={<div aria-hidden className="h-[34px] flex items-center"><div className="h-1.5 w-full rounded-lg bg-slate-800" /></div>}>
        <LazyRangeSlider
          value={props.value}
          onChange={props.onChange}
          min={props.min}
          max={props.max}
          step={props.step}
          label=""
          showValue={false}
          size="md"
          startIcon="none"
          endIcon="none"
        />
      </Suspense>
    </div>
  );
}
