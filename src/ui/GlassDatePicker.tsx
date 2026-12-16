import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlassSelect } from './GlassSelect';
// Phosphor 按图标导入（dist/csr/*）：只进用到的图标，且可随懒加载 chunk 拆分
import { CalendarBlank } from '@phosphor-icons/react/dist/csr/CalendarBlank';
import { CaretLeft } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRight } from '@phosphor-icons/react/dist/csr/CaretRight';
import { X } from '@phosphor-icons/react/dist/csr/X';

/**
 * ClaimLex 玻璃日期选择器（自研，替代原生 input[type=date]）。
 * 法律日期常在多年前（2019-2024），滚轮式 Date Reel 逐年滚动不适配；
 * 本组件 = 可直接键入的玻璃字段 + 玻璃月历浮层（年/月快速跳转 2000-2035）。
 * 接口与原生 date input 一致：value / onChange 均为 YYYY-MM-DD 字符串（可空串）。
 */

export interface GlassDatePickerProps {
  value: string;
  onChange: (value: string) => void;
  /** amber 语义色变体（履行期届满日） */
  tone?: 'accent' | 'amber';
  /** 允许清空（履行期届满日可空） */
  clearable?: boolean;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const YEAR_MIN = 2000;
const YEAR_MAX = 2035;

function parseDate(s: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return { y, m, d };
}

function fmt(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function todayStr(): string {
  const t = new Date();
  return fmt(t.getFullYear(), t.getMonth() + 1, t.getDate());
}

export function GlassDatePicker({
  value,
  onChange,
  tone = 'accent',
  clearable = false,
  placeholder = 'YYYY-MM-DD',
  title,
  ariaLabel,
}: GlassDatePickerProps) {
  const amber = tone === 'amber';
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const selected = parseDate(value);
  const today = todayStr();
  const todayParts = parseDate(today)!;
  const [view, setView] = useState(() =>
    selected ? { y: selected.y, m: selected.m } : { y: todayParts.y, m: todayParts.m },
  );
  const [focusDate, setFocusDate] = useState<string>(value || today);
  const [popStyle, setPopStyle] = useState<React.CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const focusOnOpenRef = useRef(false);

  // 外部值变化且不在编辑中时同步草稿
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  const openCalendar = (focusGrid: boolean) => {
    const base = parseDate(value) ?? todayParts;
    setView({ y: base.y, m: base.m });
    setFocusDate(value || today);
    focusOnOpenRef.current = focusGrid;
    setOpen(true);
  };

  const closeCalendar = (refocusInput = false) => {
    setOpen(false);
    if (refocusInput) inputRef.current?.focus();
  };

  // 浮层定位：默认字段下方左对齐；右溢出时左移贴边，下方空间不足时翻到上方
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const root = rootRef.current;
      const pop = popRef.current;
      if (!root || !pop) return;
      const r = root.getBoundingClientRect();
      const popW = Math.min(320, window.innerWidth - 16);
      const popH = pop.offsetHeight || 360;
      let left = r.left;
      if (left + popW > window.innerWidth - 8) left = window.innerWidth - 8 - popW;
      if (left < 8) left = 8;
      const below = window.innerHeight - r.bottom;
      const flipUp = below < popH + 12 && r.top > popH + 12;
      setPopStyle({
        position: 'fixed',
        width: popW,
        left,
        top: Math.min(Math.max(8, flipUp ? r.top - popH - 8 : r.bottom + 8), Math.max(8, window.innerHeight - popH - 8)),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, view]);

  // 打开时按来源决定焦点：按钮/键盘打开 → 聚焦日期格；点输入框打开 → 保留输入焦点可直接键入
  useEffect(() => {
    if (open && focusOnOpenRef.current) {
      cellRefs.current.get(focusDate)?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 点外部关闭 + Esc 关闭
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (rootRef.current && !rootRef.current.contains(t) && !(popRef.current && popRef.current.contains(t))) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeCalendar(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const commitDraft = () => {
    const text = draft.trim();
    if (text === value) return;
    if (text === '' && clearable) {
      onChange('');
      return;
    }
    const parsed = parseDate(text);
    if (parsed) {
      onChange(fmt(parsed.y, parsed.m, parsed.d));
    } else {
      // 非法不提交并回退
      setDraft(value);
      setInvalid(true);
      window.setTimeout(() => setInvalid(false), 900);
    }
  };

  const pick = (dateStr: string) => {
    onChange(dateStr);
    setDraft(dateStr);
    closeCalendar(true);
  };

  const moveFocus = (deltaDays: number) => {
    const base = parseDate(focusDate) ?? todayParts;
    const dt = new Date(base.y, base.m - 1, base.d + deltaDays);
    const next = fmt(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    setFocusDate(next);
    setView({ y: dt.getFullYear(), m: dt.getMonth() + 1 });
    requestAnimationFrame(() => cellRefs.current.get(next)?.focus({ preventScroll: true }));
  };

  const shiftMonth = (delta: number) => {
    const dt = new Date(view.y, view.m - 1 + delta, 1);
    setView({ y: dt.getFullYear(), m: dt.getMonth() + 1 });
  };

  const cells = useMemo(() => {
    const first = new Date(view.y, view.m - 1, 1);
    // 周一为一周之首
    const lead = (first.getDay() + 6) % 7;
    const start = new Date(view.y, view.m - 1, 1 - lead);
    return Array.from({ length: 42 }, (_, i) => {
      const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return {
        str: fmt(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()),
        day: dt.getDate(),
        inMonth: dt.getMonth() === view.m - 1,
      };
    });
  }, [view]);

  const years = useMemo(
    () => Array.from({ length: YEAR_MAX - YEAR_MIN + 1 }, (_, i) => YEAR_MIN + i),
    [],
  );

  const onGridKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'ArrowLeft': e.preventDefault(); moveFocus(-1); break;
      case 'ArrowRight': e.preventDefault(); moveFocus(1); break;
      case 'ArrowUp': e.preventDefault(); moveFocus(-7); break;
      case 'ArrowDown': e.preventDefault(); moveFocus(7); break;
      case 'Home': e.preventDefault(); moveFocus(-((parseDate(focusDate) ? (new Date(parseDate(focusDate)!.y, parseDate(focusDate)!.m - 1, parseDate(focusDate)!.d).getDay() + 6) % 7 : 0))); break;
      case 'End': e.preventDefault(); moveFocus(6 - ((parseDate(focusDate) ? (new Date(parseDate(focusDate)!.y, parseDate(focusDate)!.m - 1, parseDate(focusDate)!.d).getDay() + 6) % 7 : 0))); break;
      case 'PageUp': e.preventDefault(); shiftMonth(e.shiftKey ? -12 : -1); break;
      case 'PageDown': e.preventDefault(); shiftMonth(e.shiftKey ? 12 : 1); break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        pick(focusDate);
        break;
    }
  };

  return (
    <div ref={rootRef} className="relative" title={title}>
      <div
        className={`lg-date-field${amber ? ' lg-date-field-amber' : ''}${open ? ' lg-date-field-open' : ''}${invalid ? ' lg-date-field-invalid' : ''}`}
      >
        <CalendarBlank
          className={`w-4 h-4 shrink-0 ${amber ? 'text-amber-300/80' : 'text-blue-300/80'}`}
          weight="regular"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            setEditing(false);
            commitDraft();
          }}
          onClick={() => {
            // 鼠标点击字段即弹月历（保留输入焦点可键入）；触摸点击只聚焦键入，点日历按钮弹月历
            if (!open && window.matchMedia('(pointer: fine)').matches) openCalendar(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
              closeCalendar(false);
            } else if (e.key === 'ArrowDown' && !open) {
              e.preventDefault();
              openCalendar(true);
            }
          }}
          className={`min-w-0 flex-1 bg-transparent font-mono outline-none ${amber ? 'text-amber-200' : 'text-white'}`}
        />
        {clearable && value && (
          <button
            type="button"
            aria-label="清除日期"
            onClick={() => {
              onChange('');
              setDraft('');
              inputRef.current?.focus();
            }}
            className="lg-date-icon-btn"
          >
            <X className="w-3.5 h-3.5" aria-hidden />
          </button>
        )}
        <button
          type="button"
          data-lg-date-btn
          aria-label="打开日历选择日期"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => (open ? closeCalendar(false) : openCalendar(true))}
          className="lg-date-icon-btn"
        >
          <CaretRight className={`w-3.5 h-3.5 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} aria-hidden />
        </button>
      </div>

      {open && createPortal(
        <div className="lg-app">
        <div
          ref={popRef}
          data-lg-date-pop
          role="dialog"
          aria-label="选择日期"
          style={popStyle}
          className={`lg-date-pop${amber ? ' lg-date-pop-amber' : ''}`}
        >
          <div className="flex items-center gap-1.5 px-3 pt-3 pb-2">
            <button type="button" aria-label="上个月" onClick={() => shiftMonth(-1)} className="lg-date-nav-btn">
              <CaretLeft className="w-4 h-4" aria-hidden />
            </button>
            <GlassSelect
              ariaLabel="年份"
              size="compact"
              tone={amber ? 'amber' : 'accent'}
              menuMinWidth={120}
              value={String(view.y)}
              onChange={(v) => setView({ y: Number(v), m: view.m })}
              options={years.map((y) => ({ value: String(y), label: `${y}年` }))}
            />
            <GlassSelect
              ariaLabel="月份"
              size="compact"
              tone={amber ? 'amber' : 'accent'}
              menuMinWidth={100}
              value={String(view.m)}
              onChange={(v) => setView({ y: view.y, m: Number(v) })}
              options={Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({ value: String(m), label: `${m}月` }))}
            />
            <button type="button" aria-label="下个月" onClick={() => shiftMonth(1)} className="lg-date-nav-btn">
              <CaretRight className="w-4 h-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => pick(today)}
              className={`ml-auto shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                amber ? 'text-amber-200 hover:bg-amber-400/15' : 'text-blue-200 hover:bg-blue-400/15'
              }`}
            >
              今天
            </button>
          </div>

          <div className="grid grid-cols-7 px-2.5" aria-hidden>
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1 text-center text-[11px] font-semibold text-slate-400">
                {w}
              </div>
            ))}
          </div>

          <div role="grid" aria-label={`${view.y}年${view.m}月`} className="grid grid-cols-7 gap-0.5 px-2.5 pb-1.5" onKeyDown={onGridKeyDown}>
            {cells.map((cell) => {
              const isSelected = cell.str === value;
              const isToday = cell.str === today;
              return (
                <button
                  key={cell.str}
                  type="button"
                  role="gridcell"
                  data-lg-day
                  aria-selected={isSelected}
                  aria-label={cell.str}
                  tabIndex={cell.str === focusDate ? 0 : -1}
                  ref={(el) => {
                    if (el) cellRefs.current.set(cell.str, el);
                    else cellRefs.current.delete(cell.str);
                  }}
                  onClick={() => pick(cell.str)}
                  onFocus={() => setFocusDate(cell.str)}
                  className={[
                    'lg-date-cell',
                    cell.inMonth ? 'text-slate-100' : 'text-slate-500/70',
                    isSelected ? (amber ? 'lg-date-cell-selected-amber' : 'lg-date-cell-selected') : '',
                    isToday && !isSelected ? (amber ? 'lg-date-cell-today-amber' : 'lg-date-cell-today') : '',
                  ].join(' ')}
                >
                  <span className="font-mono">{cell.day}</span>
                  {isToday && <span className={`lg-date-today-dot${amber ? ' lg-date-today-dot-amber' : ''}`} aria-hidden />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-white/10 px-3 py-2">
            {clearable ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setDraft('');
                  closeCalendar(true);
                }}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                清除
              </button>
            ) : (
              <span className="px-2.5 py-1.5 text-xs text-slate-500">
                已选 <span className="font-mono text-slate-300">{value || '—'}</span>
              </span>
            )}
            <span className="text-[11px] text-slate-500">可直接键入 YYYY-MM-DD</span>
          </div>
        </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
