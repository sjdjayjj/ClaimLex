/**
 * 全站反馈入口（轻量，进口不拉玻璃组件）：
 * - glassAlert() 替代原生 alert()，宿主 FeedbackHost 懒加载后接管，
 *   未就绪时退回原生 alert 兜底。
 * - toast 为官方 Toast 的触发函数（@ui-sdk 行为层），
 *   GlassToaster 宿主在 feedback-host.tsx 懒加载挂载。
 */
export { toast } from '@ui-sdk/react/toast';

export type AlertItem = { id: number; title: string; message: string };

let nextId = 1;
let pushAlert: ((item: AlertItem) => void) | null = null;

export function registerAlertHost(fn: ((item: AlertItem) => void) | null) {
  pushAlert = fn;
}

/** 替代 window.alert：标题按语境给，缺省「提示」。 */
export function glassAlert(message: string, title = '提示') {
  const item = { id: nextId++, title, message };
  if (pushAlert) pushAlert(item);
  else window.alert(message);
}
