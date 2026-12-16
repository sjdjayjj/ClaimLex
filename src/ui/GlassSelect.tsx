import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown } from '@phosphor-icons/react/dist/csr/CaretDown';
import { Check } from '@phosphor-icons/react/dist/csr/Check';
import { GlassSelect as OfficialGlassSelect } from '../components/liquid-glass/glass-select';

/**
 * ClaimLex 玻璃下拉。
 * field/modal 档（参数区 6 处 + LLM 配置 1 处）用官方 liquidglass v3.1
 * GlassSelect（列表与按钮一体拉伸的真折射玻璃，UI SDK 行为层），
 * 经 .lg-official-select 材质适配压到本项目字段阶梯（36/40px、12px 字、
 * 统一磨砂、零实时 backdrop-filter），接口保持 value/onChange/options。
 * compact 档（月历浮层内年/月跳转 2 处）保留自研实现：嵌在月历浮层里
 * 再开官方顶层浮层会抢焦点/关月历，且 32px 紧凑档官方 h-12 不适配。
 */

export interface GlassSelectOption {
  value: string;
  label: string;
}

export interface GlassSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: GlassSelectOption[];
  ariaLabel?: string;
  title?: string;
  /** amber 语义色变体（计息天数基准 / 迟延履行 / 履行期月历跳转） */
  tone?: 'accent' | 'amber';
  /** field=参数字段档 36px；modal=弹窗字段档 40px；compact=月历跳转档 32px */
  size?: 'field' | 'modal' | 'compact';
  className?: string;
  /** 浮层最小宽度（长选项文案时放宽，默认跟随字段宽） */
  menuMinWidth?: number;
}

export function GlassSelect(props: GlassSelectProps) {
  const { value, onChange, options, ariaLabel, tone = 'accent', size = 'field', className = '' } = props;
  // 移动端（≤640px）不用官方真折射 Select：真机 WebGL 画布在窄字段上
  // 错位溢出、压住上方标签、文字贴底（2026-12-16 用户手机截图）。
  // 改走静态磨砂自研下拉（44px、垂直居中、零实时渲染），桌面端保留官方。
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChangeMq = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', onChangeMq);
    return () => mq.removeEventListener('change', onChangeMq);
  }, []);
  if (size === 'compact' || isMobile) return <CompactGlassSelect {...props} />;
  return (
    <div className={`lg-official-select lg-official-select-${size}${tone === 'amber' ? ' lg-official-select-amber' : ''} ${className}`}>
      <OfficialGlassSelect
        label={ariaLabel ?? '选择'}
        value={value}
        onValueChange={(v) => { if (v != null && v !== value) onChange(v); }}
        options={options}
        tempo="quick"
        className="w-full"
      />
    </div>
  );
}

function CompactGlassSelect({
  value,
  onChange,
  options,
  ariaLabel,
  title,
  tone = 'accent',
  size = 'field',
  className = '',
  menuMinWidth,
}: GlassSelectProps) {
  const amber = tone === 'amber';
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const selected = options.find((o) => o.value === value) ?? options[0];

  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  };

  const pick = (v: string) => {
    if (v !== value) onChange(v);
    close(true);
  };

  // 浮层定位：字段下方左对齐；右溢出贴边，下方空间不足翻到上方，高度封顶滚动
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(Math.max(r.width, menuMinWidth ?? 0), vw - 16);
      let left = r.left;
      if (left + width > vw - 8) left = vw - 8 - width;
      if (left < 8) left = 8;
      const estH = Math.min(options.length * 44 + 12, 336);
      const below = vh - r.bottom - 12;
      const above = r.top - 12;
      const flipUp = below < Math.min(estH, 220) && above > below;
      const maxHeight = Math.max(140, Math.min(336, flipUp ? above : below));
      setMenuStyle({
        position: 'fixed',
        width,
        left,
        maxHeight,
        ...(flipUp ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, options.length, menuMinWidth]);

  // 打开后聚焦选中项并滚入可视区（键盘 ↑↓ 从选中项起步）
  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current.get(value) ?? itemRefs.current.get(options[0]?.value);
    el?.focus({ preventScroll: true });
    // 只滚菜单内部，不用 scrollIntoView（会连带滚动页面，浮层是 fixed 会跑出视口）
    const menu = menuRef.current;
    if (el && menu) {
      const center = () => { menu.scrollTop = Math.max(0, el.offsetTop - menu.clientHeight / 2 + el.offsetHeight / 2); };
      center();
      requestAnimationFrame(center);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 点外部关闭
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    // 全局 Esc（捕获阶段拦截：嵌套在月历浮层里时只关下拉、不关月历）
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const focusItem = (idx: number) => {
    const clamped = Math.max(0, Math.min(options.length - 1, idx));
    const el = itemRefs.current.get(options[clamped].value);
    el?.focus({ preventScroll: true });
    const menu = menuRef.current;
    if (el && menu) {
      if (el.offsetTop < menu.scrollTop) menu.scrollTop = el.offsetTop - 6;
      else if (el.offsetTop + el.offsetHeight > menu.scrollTop + menu.clientHeight)
        menu.scrollTop = el.offsetTop + el.offsetHeight - menu.clientHeight + 6;
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const current = options.findIndex((o) => o.value === (document.activeElement as HTMLElement)?.dataset?.lgValue);
    if (e.key === 'ArrowDown') { e.preventDefault(); focusItem(current + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem(current - 1); }
    else if (e.key === 'Home') { e.preventDefault(); focusItem(0); }
    else if (e.key === 'End') { e.preventDefault(); focusItem(options.length - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') { setOpen(false); }
  };

  return (
    <div ref={rootRef} data-lg-select className={`relative ${size === 'compact' ? 'shrink-0' : 'w-full'} ${className}`}>
      <button
        ref={btnRef}
        type="button"
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          } else if (open && e.key === 'Escape') {
            e.preventDefault();
            close();
          }
        }}
        className={`lg-select-btn lg-select-${size}${amber ? ' lg-select-amber' : ''}${open ? ' lg-select-open' : ''}`}
      >
        <span className="min-w-0 flex-1 truncate text-left">{selected?.label}</span>
        <CaretDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''} ${amber ? 'text-amber-300/90' : 'text-blue-200/90'}`}
          aria-hidden
        />
      </button>

      {open && createPortal(
        <div className="lg-app">
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            onKeyDown={onMenuKeyDown}
            className={`lg-select-menu${amber ? ' lg-select-menu-amber' : ''}`}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  ref={(el) => {
                    if (el) itemRefs.current.set(opt.value, el);
                    else itemRefs.current.delete(opt.value);
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-lg-value={opt.value}
                  onClick={() => pick(opt.value)}
                  className={`lg-select-option${isSelected ? (amber ? ' lg-select-option-selected-amber' : ' lg-select-option-selected') : ''}`}
                >
                  <span className="min-w-0 flex-1">{opt.label}</span>
                  {isSelected && <Check className="h-4 w-4 shrink-0" weight="bold" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
