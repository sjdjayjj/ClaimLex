/**
 * Cloudflare Pages Functions 登录鉴权接口
 * 校验用户名密码后签发 HMAC 会话令牌，供 /api/llm-proxy 转发前鉴权使用。
 *
 * 鉴权配置优先读取环境变量 CLAIMLEX_USER / CLAIMLEX_PASS / CLAIMLEX_SESSION_SECRET；
 * 缺失时回落到演示值（见 functions/_shared/security.ts 的说明，仅限公开演示环境）。
 */
import { MAX_BODY_BYTES, createRateLimiter, resolveAuthConfig } from '../_shared/security';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 会话有效期 12 小时

// 演示站点放宽到每分钟 60 次，避免正常访客被误挡；生产应叠加 WAF Rate Limiting
const loginLimiter = createRateLimiter(60, 60 * 1000);

interface PagesFunctionContext {
  request: Request;
  env?: Record<string, string | undefined>;
}

async function hmacSign(payload: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** 常量时间字符串比较，避免逐字符短路泄漏长度/前缀信息 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 校验会话令牌（格式: encodeURIComponent(username).expiresAt.signature）
 */
export async function verifySessionToken(token: string | null | undefined, secret: string): Promise<boolean> {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const expiresAt = Number(parts[1]);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  let username: string;
  try {
    username = decodeURIComponent(parts[0]);
  } catch {
    return false;
  }
  const expected = await hmacSign(`${username}.${expiresAt}`, secret);
  return safeEqual(expected, parts[2]);
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const req = context.request;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  if (req.method !== 'POST') {
    return json({ error: { message: 'Method Not Allowed' } }, 405);
  }

  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'unknown';
  if (!loginLimiter(ip)) {
    return json({ error: { message: '请求过于频繁，请稍后再试' } }, 429);
  }

  // 请求体上限：先查 content-length，再校验实际字节
  const declaredLength = Number(req.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json({ error: { message: '请求体过大' } }, 413);
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return json({ error: { message: '请求参数不合法' } }, 400);
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return json({ error: { message: '请求体过大' } }, 413);
  }

  let body: any;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return json({ error: { message: '请求参数不合法' } }, 400);
  }

  const username = String(body?.username ?? '').trim();
  const password = String(body?.password ?? '');

  const auth = resolveAuthConfig(context.env);
  if (!safeEqual(username, auth.username) || !safeEqual(password, auth.password)) {
    return json({ error: { message: '用户名或密码错误' } }, 401);
  }

  const expiresAt = Date.now() + SESSION_TTL_MS;
  const signature = await hmacSign(`${auth.username}.${expiresAt}`, auth.sessionSecret);
  const token = `${encodeURIComponent(auth.username)}.${expiresAt}.${signature}`;

  return json({ ok: true, username: auth.username, token, expiresAt });
}
