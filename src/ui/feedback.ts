/**
 * 全站反馈入口（轻量，进口不拉玻璃组件）：
 * - glassAlert() 替代原生 alert()，宿主 FeedbackHost 懒加载后接管，
 *   未就绪时先排队，宿主注册后补发（无原生 alert）。
 * - toast 为官方 Toast 的触发函数（@ui-sdk 行为层），
 *   GlassToaster 宿主在 feedback-host.tsx 懒加载挂载。
 */
export { toast } from '@ui-sdk/react/toast';

export type AlertItem = { id: number; title: string; message: string };

let nextId = 1;
let pushAlert: ((item: AlertItem) => void) | null = null;
/** 宿主未就绪（懒加载中/登录与主界面切换间隙）时先排队，宿主注册后补发，不再退回原生 alert。 */
const pendingAlerts: AlertItem[] = [];

export function registerAlertHost(fn: ((item: AlertItem) => void) | null) {
  pushAlert = fn;
  if (fn && pendingAlerts.length > 0) {
    pendingAlerts.splice(0).forEach((item) => fn(item));
  }
}

/** 替代 window.alert：标题按语境给，缺省「提示」。 */
export function glassAlert(message: string, title = '提示') {
  const item = { id: nextId++, title, message };
  if (pushAlert) pushAlert(item);
  else pendingAlerts.push(item);
}
