/**
 * Cloudflare Pages Functions 全球边缘通用转发代理
 * 解决浏览器前端直接调用大模型接口时的 CORS 跨域拦截
 * 需携带登录后签发的 x-claimlex-auth 会话令牌方可转发
 *
 * 安全约束：
 * - 仅允许 https 目标，拒绝环回/私网/链路本地/云元数据字面量地址
 * - 只转发业务必需请求头，内部头（x-claimlex-auth / x-target-url / cf-* 等）一律剥离
 * - 请求体上限 5MB，错误响应统一泛化（不向上游调用方回传内部错误细节）
 */
import { verifySessionToken } from './login';
import {
  MAX_BODY_BYTES,
  createRateLimiter,
  isBlockedHostname,
  resolveAuthConfig,
} from '../_shared/security';

// 演示站点放宽到每分钟 240 次；生产应叠加 WAF Rate Limiting 或 Durable Object
const proxyLimiter = createRateLimiter(240, 60 * 1000);

/** 业务必需、允许转发的常规请求头 */
const ALLOWED_HEADERS = new Set([
  'content-type',
  'accept',
  'accept-language',
  'authorization',
  'user-agent',
  'x-api-key',
  'api-key',
  'anthropic-version',
  'anthropic-beta',
  'openai-beta',
  'x-api-version',
  'x-goog-api-key',
]);

/** 内部/逐跳请求头，永不转发 */
const BLOCKED_HEADERS = new Set([
  'host',
  'x-target-url',
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'accept-encoding',
  'cookie',
  'origin',
  'referer',
]);

interface PagesFunctionContext {
  request: Request;
  env?: Record<string, string | undefined>;
}

/**
 * 白名单式转发：只放行业务必需头，以及厂商自定义的 x-* 头（内部前缀除外）。
 */
function shouldForwardHeader(name: string): boolean {
  const n = name.toLowerCase();
  if (BLOCKED_HEADERS.has(n)) return false;
  if (
    n.startsWith('x-claimlex-') ||
    n.startsWith('cf-') ||
    n.startsWith('x-forwarded-') ||
    n.startsWith('x-real-')
  ) {
    return false;
  }
  return ALLOWED_HEADERS.has(n) || n.startsWith('x-');
}

/** 同源 CORS：仅当 Origin 与本站 host 一致时回显，避免对任意站点开放 */
function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin) return {};
  try {
    const originUrl = new URL(origin);
    const selfUrl = new URL(req.url);
    if (originUrl.host === selfUrl.host) {
      return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, x-claimlex-auth, x-target-url, authorization',
        Vary: 'Origin',
      };
    }
  } catch {
    /* Origin 非法则不回显 CORS 头 */
  }
  return {};
}

/** 清理上游响应头：去掉逐跳头与已由运行时处理的编码头 */
function sanitizeResponseHeaders(headers: Headers, cors: Record<string, string>): Headers {
  const out = new Headers();
  headers.forEach((value, key) => {
    const k = key.toLowerCase();
    if (['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'set-cookie'].includes(k)) {
      return;
    }
    if (k === 'access-control-allow-origin') return;
    out.set(key, value);
  });
  Object.entries(cors).forEach(([k, v]) => out.set(k, v));
  return out;
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const req = context.request;
  const cors = corsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...cors },
    });

  if (req.method === 'OPTIONS') {
    // 非同源预检直接拒绝
    if (req.headers.get('origin') && !cors['Access-Control-Allow-Origin']) {
      return json({ error: { message: 'Forbidden' } }, 403);
    }
    return new Response(null, { status: 204, headers: cors });
  }

  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'unknown';
  if (!proxyLimiter(ip)) {
    return json({ error: { message: '请求过于频繁，请稍后再试' } }, 429);
  }

  // 会话鉴权：未登录或令牌无效/过期一律拒绝转发
  const sessionToken = req.headers.get('x-claimlex-auth');
  const auth = resolveAuthConfig(context.env);
  const isAuthenticated = await verifySessionToken(sessionToken, auth.sessionSecret);
  if (!isAuthenticated) {
    return json({ error: { message: '会话无效或已过期，请重新登录' } }, 401);
  }

  const targetUrlStr = req.headers.get('x-target-url');
  if (!targetUrlStr) {
    return json({ error: { message: 'Missing x-target-url header' } }, 400);
  }

  let targetUrl: URL;
  try {
    targetUrl = new URL(targetUrlStr);
  } catch {
    return json({ error: { message: '目标地址不可用' } }, 400);
  }

  // SSRF 收口：仅 https，且拒绝环回/私网/元数据等字面量地址
  if (targetUrl.protocol !== 'https:') {
    return json({ error: { message: '目标地址不可用' } }, 400);
  }
  if (isBlockedHostname(targetUrl.hostname)) {
    return json({ error: { message: '目标地址不可用' } }, 400);
  }

  // 请求体上限：先查 content-length，再校验实际字节
  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json({ error: { message: '请求体过大' } }, 413);
  }

  const forwardHeaders = new Headers();
  req.headers.forEach((value, key) => {
    if (shouldForwardHeader(key)) forwardHeaders.set(key, value);
  });
  forwardHeaders.set('host', targetUrl.host);

  let bodyBuffer: ArrayBuffer | undefined;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try {
      bodyBuffer = await req.arrayBuffer();
    } catch {
      return json({ error: { message: '请求参数不合法' } }, 400);
    }
    if (bodyBuffer.byteLength > MAX_BODY_BYTES) {
      return json({ error: { message: '请求体过大' } }, 413);
    }
    forwardHeaders.set('content-length', String(bodyBuffer.byteLength));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90 * 1000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: forwardHeaders,
      body: bodyBuffer,
      redirect: 'manual', // 不自动跟随重定向，避免跳转绕过 SSRF 校验
      signal: controller.signal,
    });

    // 重定向直接拒绝，要求调用方使用最终地址
    if (response.status >= 300 && response.status < 400) {
      return json({ error: { message: '目标地址不可用' } }, 400);
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: sanitizeResponseHeaders(response.headers, cors),
    });
  } catch (err: any) {
    // 内部细节只写日志，不回传调用方
    console.error('[ClaimLex] 边缘代理转发失败:', err?.name || 'unknown', err?.message || '');
    if (err?.name === 'AbortError') {
      return json({ error: { message: '上游服务响应超时' } }, 504);
    }
    return json({ error: { message: '上游服务请求失败' } }, 502);
  } finally {
    clearTimeout(timer);
  }
}
