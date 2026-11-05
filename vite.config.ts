import { defineConfig, loadEnv, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import dns from 'node:dns/promises';
import crypto from 'node:crypto';
import { URL } from 'node:url';
import {
  AuthConfig,
  MAX_BODY_BYTES,
  createRateLimiter,
  isBlockedHostname,
  resolveAuthConfig,
} from './functions/_shared/security';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 会话有效期 12 小时

/**
 * HMAC-SHA256 签名（Node 环境）
 */
function hmacSignNode(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

/** 常量时间比较，避免逐字符短路 */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * 校验会话令牌（格式: encodeURIComponent(username).expiresAt.signature）
 */
function verifySessionTokenNode(token: string | undefined, secret: string): boolean {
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
  const expected = hmacSignNode(`${username}.${expiresAt}`, secret);
  return safeEqual(expected, parts[2]);
}

/** 带 5MB 上限读取请求体；超限时返回 ok=false（停止继续缓存） */
function readBodyLimited(
  req: http.IncomingMessage,
  limit: number
): Promise<{ ok: boolean; buffer: Buffer }> {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declared) && declared > limit) {
      resolve({ ok: false, buffer: Buffer.alloc(0) });
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let overLimit = false;
    req.on('data', (chunk) => {
      if (overLimit) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > limit) {
        overLimit = true;
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => resolve({ ok: !overLimit, buffer: Buffer.concat(chunks) }));
    req.on('error', () => resolve({ ok: false, buffer: Buffer.alloc(0) }));
  });
}

/**
 * 本地开发登录接口插件：与 functions/api/login.ts 保持一致的校验与令牌签发逻辑
 */
function loginPlugin(auth: AuthConfig): Plugin {
  // 演示站点放宽到每分钟 60 次
  const limiter = createRateLimiter(60, 60 * 1000);

  return {
    name: 'claimlex-login-plugin',
    configureServer(server) {
      server.middlewares.use('/api/login', async (req, res) => {
        res.setHeader('Content-Type', 'application/json');

        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: { message: 'Method Not Allowed' } }));
          return;
        }

        const ip = req.socket.remoteAddress || 'unknown';
        if (!limiter(ip)) {
          res.statusCode = 429;
          res.end(JSON.stringify({ error: { message: '请求过于频繁，请稍后再试' } }));
          return;
        }

        const { ok, buffer } = await readBodyLimited(req, MAX_BODY_BYTES);
        if (!ok) {
          res.statusCode = 413;
          res.end(JSON.stringify({ error: { message: '请求体过大' } }));
          return;
        }

        let body: any;
        try {
          body = JSON.parse(buffer.toString('utf-8') || '{}');
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: { message: '请求参数不合法' } }));
          return;
        }

        const username = String(body?.username ?? '').trim();
        const password = String(body?.password ?? '');

        if (!safeEqual(username, auth.username) || !safeEqual(password, auth.password)) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: { message: '用户名或密码错误' } }));
          return;
        }

        const expiresAt = Date.now() + SESSION_TTL_MS;
        const signature = hmacSignNode(`${auth.username}.${expiresAt}`, auth.sessionSecret);
        const token = `${encodeURIComponent(auth.username)}.${expiresAt}.${signature}`;
        res.end(JSON.stringify({ ok: true, username: auth.username, token, expiresAt }));
      });
    },
  };
}

/**
 * 常见本地科学上网代理端口候选
 */
const COMMON_PROXY_PORTS = [10808, 7890, 7897, 10809, 1080, 8080];

/**
 * 探测本地可用的 HTTP CONNECT 代理地址
 */
async function detectLocalProxy(): Promise<{ host: string; port: number } | null> {
  // 1. 优先使用环境变量
  const envProxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY;
  if (envProxy) {
    try {
      const parsed = new URL(envProxy.startsWith('http') ? envProxy : `http://${envProxy}`);
      return { host: parsed.hostname, port: Number(parsed.port) || 10808 };
    } catch {}
  }

  // 2. 依次探测本地代理端口
  for (const port of COMMON_PROXY_PORTS) {
    const isAlive = await new Promise<boolean>((resolve) => {
      const sock = net.connect({ host: '127.0.0.1', port, timeout: 200 }, () => {
        sock.destroy();
        resolve(true);
      });
      sock.on('error', () => resolve(false));
      sock.on('timeout', () => {
        sock.destroy();
        resolve(false);
      });
    });
    if (isAlive) {
      return { host: '127.0.0.1', port };
    }
  }

  return null;
}

/**
 * 通过 HTTP CONNECT 隧道创建安全 TLS 连接
 */
function createTunneledTLSSocket(
  proxy: { host: string; port: number },
  targetHost: string,
  targetPort: number
): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const connectReq = http.request({
      host: proxy.host,
      port: proxy.port,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers: {
        Host: `${targetHost}:${targetPort}`,
      },
    });

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`代理拒绝建立隧道 (HTTP ${res.statusCode} ${res.statusMessage})`));
      }

      // 在已建立的 TCP 隧道上进行 TLS 握手
      const tlsSocket = tls.connect({
        socket,
        servername: targetHost,
      }, () => {
        resolve(tlsSocket);
      });

      tlsSocket.on('error', (err) => {
        reject(new Error(`与目标服务器建立 TLS 握手失败: ${err.message}`));
      });
    });

    connectReq.on('error', (err) => {
      reject(new Error(`连接本地代理 ${proxy.host}:${proxy.port} 失败: ${err.message}`));
    });

    connectReq.setTimeout(10000, () => {
      connectReq.destroy();
      reject(new Error(`连接本地代理超时 (10s)`));
    });

    connectReq.end();
  });
}

/**
 * 判断解析后的 IP 是否属于环回/私网/链路本地/云元数据等禁止访问网段。
 */
function isBlockedIp(ip: string): boolean {
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b, c, d] = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if ([a, b, c, d].some(n => n > 255)) return true;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 链路本地 / 云元数据
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
    if (a >= 224) return true; // 组播与保留段
    return false;
  }

  const v6 = ip.trim().toLowerCase();
  if (v6 === '::' || v6 === '::1') return true;
  const mapped = v6.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) return isBlockedIp(mapped[1]);
  const first = parseInt(v6.split(':')[0] || '0', 16);
  if (Number.isNaN(first)) return true;
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
  return false;
}

/**
 * 解析并校验目标主机，返回可用于直连的公网 IP（防止 DNS rebinding 时连接被解析到私网）。
 */
async function resolvePublicAddress(hostname: string): Promise<string> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) {
    throw new Error('BLOCKED_TARGET');
  }

  // 字面量 IP：直接判定，无需 DNS
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    if (isBlockedIp(host)) throw new Error('BLOCKED_TARGET');
    return host;
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) throw new Error('BLOCKED_TARGET');
  for (const record of records) {
    if (isBlockedIp(record.address)) throw new Error('BLOCKED_TARGET');
  }
  return records[0].address;
}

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

/** 白名单式转发：只放行业务必需头与厂商自定义 x-* 头（内部前缀除外） */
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

/**
 * 本地开发大模型通用转发代理插件
 * 彻底解决前端浏览器的跨域 (CORS) 拦截，并自动接驳本地科学上网代理
 */
function llmProxyPlugin(auth: AuthConfig): Plugin {
  // 演示站点放宽到每分钟 240 次
  const limiter = createRateLimiter(240, 60 * 1000);

  return {
    name: 'llm-proxy-plugin',
    configureServer(server) {
      server.middlewares.use('/api/llm-proxy', async (req, res) => {
        const origin = req.headers.origin;
        const sameOrigin = !origin || (() => {
          try {
            return new URL(origin).host === req.headers.host;
          } catch {
            return false;
          }
        })();

        if (origin && sameOrigin) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'content-type, x-claimlex-auth, x-target-url, authorization');

        if (req.method === 'OPTIONS') {
          res.statusCode = origin && !sameOrigin ? 403 : 204;
          res.end();
          return;
        }

        const replyJson = (status: number, message: string) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message } }));
        };

        // 会话鉴权：未登录或令牌无效/过期一律拒绝转发
        const authToken = req.headers['x-claimlex-auth'] as string | undefined;
        if (!verifySessionTokenNode(authToken, auth.sessionSecret)) {
          replyJson(401, '会话无效或已过期，请重新登录');
          return;
        }

        const ip = req.socket.remoteAddress || 'unknown';
        if (!limiter(ip)) {
          replyJson(429, '请求过于频繁，请稍后再试');
          return;
        }

        const targetUrlStr = req.headers['x-target-url'] as string;
        if (!targetUrlStr) {
          replyJson(400, '缺少 x-target-url 请求头');
          return;
        }

        let targetUrl: URL;
        try {
          targetUrl = new URL(targetUrlStr);
        } catch {
          replyJson(400, '目标地址不可用');
          return;
        }

        // SSRF 收口：仅 https + 解析后公网 IP 校验
        if (targetUrl.protocol !== 'https:') {
          replyJson(400, '目标地址不可用');
          return;
        }

        let resolvedIp: string;
        try {
          resolvedIp = await resolvePublicAddress(targetUrl.hostname);
        } catch (err: any) {
          if (err?.message === 'BLOCKED_TARGET') {
            replyJson(400, '目标地址不可用');
            return;
          }
          console.error('[LLM Proxy DNS Error]:', err?.message);
          replyJson(502, '上游服务请求失败');
          return;
        }

        const { ok, buffer } = await readBodyLimited(req, MAX_BODY_BYTES);
        if (!ok) {
          replyJson(413, '请求体过大');
          return;
        }

        // 准备转发 Headers（白名单式，内部头一律剥离）
        const forwardHeaders: Record<string, string | string[]> = {};
        for (const [k, v] of Object.entries(req.headers)) {
          if (!shouldForwardHeader(k)) continue;
          if (v !== undefined) forwardHeaders[k] = v;
        }
        forwardHeaders['host'] = targetUrl.host;
        forwardHeaders['content-length'] = buffer.length.toString();

        const targetPort = targetUrl.port ? Number(targetUrl.port) : 443;
        const isForeignHost = /googleapis\.com|google\.com|openai\.com|anthropic\.com/i.test(targetUrl.hostname);
        const detectedProxy = await detectLocalProxy();

        try {
          let proxyReq: http.ClientRequest;

          // 境外服务且检测到本地代理可用时，通过代理隧道转发
          if (detectedProxy && (isForeignHost || process.env.HTTPS_PROXY)) {
            const tlsSocket = await createTunneledTLSSocket(detectedProxy, targetUrl.hostname, targetPort);

            proxyReq = https.request({
              path: targetUrl.pathname + targetUrl.search,
              method: req.method || 'POST',
              headers: forwardHeaders,
              createConnection: () => tlsSocket,
              timeout: 90000,
            });
          } else {
            // 直连：连接到已校验的解析 IP，SNI/Host 仍使用原始域名（防 DNS rebinding）
            proxyReq = https.request({
              host: resolvedIp,
              port: targetPort,
              servername: targetUrl.hostname,
              path: targetUrl.pathname + targetUrl.search,
              method: req.method || 'POST',
              headers: forwardHeaders,
              timeout: 90000,
            });
          }

          proxyReq.on('response', (proxyRes) => {
            res.statusCode = proxyRes.statusCode || 200;
            for (const [hk, hv] of Object.entries(proxyRes.headers)) {
              const lower = hk.toLowerCase();
              if (hv === undefined) continue;
              if (['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie'].includes(lower)) continue;
              if (lower === 'access-control-allow-origin') continue;
              res.setHeader(hk, hv);
            }
            if (origin && sameOrigin) res.setHeader('Access-Control-Allow-Origin', origin);
            proxyRes.pipe(res);
          });

          proxyReq.on('error', (err: any) => {
            console.error('[LLM Proxy Forward Error]:', err.message);
            replyJson(502, '上游服务请求失败');
          });

          proxyReq.on('timeout', () => {
            proxyReq.destroy();
            replyJson(504, '上游服务响应超时');
          });

          if (buffer.length > 0) {
            proxyReq.write(buffer);
          }
          proxyReq.end();
        } catch (tunnelError: any) {
          console.error('[Tunnel Error]:', tunnelError.message);
          replyJson(502, '上游服务请求失败');
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const env: Record<string, string | undefined> = { ...fileEnv, ...process.env };
  const auth = resolveAuthConfig(env);

  if (!env.CLAIMLEX_USER || !env.CLAIMLEX_PASS || !env.CLAIMLEX_SESSION_SECRET) {
    console.warn(
      '[ClaimLex] 未完整配置 CLAIMLEX_USER / CLAIMLEX_PASS / CLAIMLEX_SESSION_SECRET，正在使用演示凭据（仅限公开演示环境）。'
    );
  }

  return {
    plugins: [react(), loginPlugin(auth), llmProxyPlugin(auth)],
    server: {
      port: 5173,
      host: true,
    },
  };
});
