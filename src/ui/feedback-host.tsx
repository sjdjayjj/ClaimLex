import { useEffect, useState } from 'react';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '../components/liquid-glass/glass-dialog';
import { GlassToaster } from '../components/liquid-glass/glass-toast';
import { registerAlertHost, type AlertItem } from './feedback';
import { useIsDark } from './theme';

/**
 * 全站反馈宿主（官方 liquidglass v3.1，懒加载不进首屏）：
 * - 官方 GlassDialog alert 形态承接 glassAlert()（替代原生 alert）。
 * - 官方 GlassToaster 承接 toast()；gather={false} 关页面倾斜动效
 *   （实时快照重绘，与性能红线冲突），Toast 本体玻璃保留。
 */
export function FeedbackHost() {
  const [queue, setQueue] = useState<AlertItem[]>([]);
  const dark = useIsDark();
  // 统一磨砂：tint 拉高近实色，tintColor 随主题（深蓝灰 / 近白）
  const tintColor = dark ? '#182540' : '#ffffff';
  const optics = { tintColor, saturation: dark ? 1.1 : 1.05, dark: { tintColor } };

  useEffect(() => {
    registerAlertHost((item) => setQueue((q) => [...q, item]));
    return () => {
      registerAlertHost(null);
    };
  }, []);

  const current = queue[0];

  return (
    <>
      <GlassToaster
        gather={false}
        tint={0.92}
        blur={4}
        optics={optics}
        title="通知"
        labels={{ less: '收起', clear: '清除' }}
        aria-label="通知"
      />
      {current && (
        <GlassDialog
          alert
          open
          onOpenChange={(open) => {
            if (!open) setQueue((q) => q.slice(1));
          }}
        >
          <GlassDialogContent className="lg-alert-pane" tint={0.94} blur={4} optics={optics}>
            <GlassDialogTitle>{current.title}</GlassDialogTitle>
            <GlassDialogDescription className="whitespace-pre-line">
              {current.message}
            </GlassDialogDescription>
            <GlassDialogFooter>
              <GlassDialogClose variant="solid">知道了</GlassDialogClose>
            </GlassDialogFooter>
          </GlassDialogContent>
        </GlassDialog>
      )}
    </>
  );
}
