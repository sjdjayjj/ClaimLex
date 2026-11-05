/**
 * 边缘函数与本地 Vite 中间件共用的安全配置/校验工具。
 * 该文件不得依赖任何 Node 或 Workers 专属 API，以保证两端可同时引用。
 */

/**
 * 演示站点专用登录凭据（当前为公开演示环境，访客可直接使用）。
 *
 * ⚠️ 生产部署若承载真实客户数据，必须改为「仅从环境变量读取，缺失即拒绝服务（fail closed）」，
 * 严禁把本文件的演示值带进真实部署。演示值只允许集中在本文件，不得散落到其他模块。
 */
export const DEMO_AUTH = {
  username: 'claimlex',
  password: 'citicsz',
  sessionSecret: 'claimlex-session-secret-2026',
} as const;

export interface AuthConfig {
  username: string;
  password: string;
  sessionSecret: string;
}

/**
 * 解析鉴权配置：优先读取环境变量，缺失时才回落到演示值（仅演示模式）。
 */
export function resolveAuthConfig(env?: Record<string, string | undefined>): AuthConfig {
  return {
    username: (env?.CLAIMLEX_USER || DEMO_AUTH.username).trim(),
    password: env?.CLAIMLEX_PASS || DEMO_AUTH.password,
    sessionSecret: env?.CLAIMLEX_SESSION_SECRET || DEMO_AUTH.sessionSecret,
  };
}

/** 请求体上限 5MB（先查 content-length，再校验实际字节） */
export const MAX_BODY_BYTES = 5 * 1024 * 1024;

/**
 * 字面量主机名是否指向环回/私网/链路本地/云元数据等禁止访问的目标。
 * 边缘运行时无法做 DNS 解析，因此这里只做字面量判断；本地 Vite 侧另有 DNS 解析后的 IP 校验。
 */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;

  // 本地回环与云元数据惯用域名
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === 'metadata.google.internal' || host === 'metadata') return true;

  // IPv4 字面量
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    const [c, d] = [Number(v4[3]), Number(v4[4])];
    if ([a, b, c, d].some(n => n > 255)) return true;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 链路本地 / 云元数据
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
    if (a >= 224) return true; // 组播与保留段
    return false;
  }

  // IPv6 字面量（含 IPv4-mapped）
  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    const mapped = host.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mapped) return isBlockedHostname(mapped[1]);
    const first = parseInt(host.split(':')[0] || '0', 16);
    if (Number.isNaN(first)) return true;
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地地址
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    return false;
  }

  return false;
}

/**
 * 简易滑动窗口限流。
 * 注意：Cloudflare Pages Functions 无可用的分布式存储，这里是「单实例内存」尽力而为；
 * 生产环境应叠加 Cloudflare WAF Rate Limiting 或 Durable Object。
 * 演示站点故意放宽阈值，避免正常访客被挡在门外。
 */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    // 控制内存占用：条目过多时清理过期记录
    if (hits.size > 5000) {
      for (const [k, v] of hits) {
        if (v.length === 0 || v[v.length - 1] < now - windowMs) hits.delete(k);
      }
    }
    return true;
  };
}

/** 读取客户端 IP（边缘优先使用 cf-connecting-ip） */
export function clientIpFromHeaders(headers: Headers, fallback = 'unknown'): string {
  return headers.get('cf-connecting-ip') || headers.get('x-real-ip') || fallback;
}
