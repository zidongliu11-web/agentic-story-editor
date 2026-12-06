import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const MAX_BODY_BYTES = 1024 * 512; // 512 KB
const DEFAULT_UPSTREAM_TIMEOUT_MS = 30_000;

/**
 * Minimal zero-dependency .env parser.
 * Only sets keys that are not already present in process.env.
 */
export function loadDotEnv(envPath = path.join(PROJECT_ROOT, '.env')) {
  const parsed = {};
  if (!fs.existsSync(envPath)) return parsed;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
    if (!(key in process.env) || process.env[key] === '') {
      process.env[key] = val;
    }
  }
  return parsed;
}

function isAllowedCorsOrigin(origin, env) {
  if (!origin || typeof origin !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  // Always allow local development origins on http
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]')
  ) {
    return true;
  }

  // Optional explicit allowlist via CORS_ALLOW_ORIGIN or CORS_ORIGIN (comma-separated)
  const rawList = String(env.CORS_ALLOW_ORIGIN || env.CORS_ORIGIN || '').trim();
  if (!rawList) return false;
  const allowed = rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

function buildCorsHeaders(req, env) {
  const origin = req.headers.origin;
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-BYOK-Api-Key',
  };
  if (origin && isAllowedCorsOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function sendJson(req, res, env, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...buildCorsHeaders(req, env),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request body exceeds 512KB limit'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        reject(Object.assign(new Error('Empty JSON request body'), { statusCode: 400 }));
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Malformed JSON request body'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => {
      reject(Object.assign(err, { statusCode: 400 }));
    });
  });
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ipRaw) {
  const ip = ipRaw.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::' || ip === '::1') return true;
  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateOrReservedIpv4(tail);
    }
    const hexPair = tail.split(':');
    if (hexPair.length === 2) {
      const hi = parseInt(hexPair[0], 16);
      const lo = parseInt(hexPair[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const mapped = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIpv4(mapped);
      }
    }
    return true;
  }
  const firstSegment = ip.split(':')[0] || '';
  const firstWord = parseInt(firstSegment, 16);
  if (!Number.isNaN(firstWord)) {
    // fc00::/7 (Unique Local)
    if ((firstWord & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-Local)
    if ((firstWord & 0xffc0) === 0xfe80) return true;
    // ff00::/8 (Multicast)
    if ((firstWord & 0xff00) === 0xff00) return true;
  }
  return false;
}

/**
 * Validates and normalizes an upstream LLM base URL.
 * - Untrusted client BYOK URLs (`isServerConfigured: false`) require https: and
 *   forbid credentials, localhost, private RFC1918/IPv6 ranges, and cloud metadata endpoints.
 * - Server-configured `.env` URLs allow local Ollama/vLLM endpoints while still
 *   blocking embedded URL credentials and cloud metadata hosts.
 */
export function validateBaseUrl(rawUrl, { isServerConfigured = false } = {}) {
  const cleaned = String(rawUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, error: 'LLM Base URL 格式非法。' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '禁止在 LLM Base URL 中内嵌用户名或密码凭据。' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'LLM Base URL 仅支持 http:// 或 https:// 协议。' };
  }

  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, '');

  // Always block cloud metadata domains / link-local metadata IP even on server config
  if (
    bareHost === '169.254.169.254' ||
    bareHost === 'metadata.google.internal' ||
    bareHost === 'metadata.goog' ||
    bareHost.endsWith('.internal')
  ) {
    return { ok: false, error: '拒绝访问云元数据或内部保留地址 (SSRF 防护)。' };
  }

  if (!isServerConfigured) {
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: '客户端 BYOK 自定义 Base URL 必须使用 https:// 协议。' };
    }

    if (
      bareHost === 'localhost' ||
      bareHost.endsWith('.localhost') ||
      bareHost.endsWith('.local') ||
      bareHost === '0.0.0.0'
    ) {
      return { ok: false, error: '客户端 BYOK Base URL 不允许指向本机或局域网主机 (SSRF 防护)。' };
    }

    const ipKind = net.isIP(bareHost);
    if (ipKind === 4 && isPrivateOrReservedIpv4(bareHost)) {
      return { ok: false, error: '客户端 BYOK Base URL 不允许指向内网/保留 IPv4 网段 (SSRF 防护)。' };
    }
    if (ipKind === 6 && isPrivateOrReservedIpv6(bareHost)) {
      return { ok: false, error: '客户端 BYOK Base URL 不允许指向本机/内网 IPv6 地址 (SSRF 防护)。' };
    }
  }

  return { ok: true, url: cleaned };
}

function validateChatRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Request body must be a JSON object.';
  }
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return 'Field "messages" must be a non-empty array.';
  }
  for (let i = 0; i < body.messages.length; i += 1) {
    const msg = body.messages[i];
    if (!msg || typeof msg !== 'object') {
      return `messages[${i}] must be an object.`;
    }
    if (!['system', 'user', 'assistant'].includes(msg.role)) {
      return `messages[${i}].role must be one of "system" | "user" | "assistant".`;
    }
    if (typeof msg.content !== 'string' || msg.content.length === 0) {
      return `messages[${i}].content must be a non-empty string.`;
    }
  }
  if (body.temperature !== undefined) {
    if (typeof body.temperature !== 'number' || body.temperature < 0 || body.temperature > 2) {
      return 'Field "temperature" must be a number between 0 and 2.';
    }
  }
  if (body.max_tokens !== undefined) {
    if (typeof body.max_tokens !== 'number' || body.max_tokens < 1 || body.max_tokens > 8192) {
      return 'Field "max_tokens" must be a number between 1 and 8192.';
    }
  }
  return null;
}

export function createGatewayServer(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : Number(env.LLM_TIMEOUT_MS || DEFAULT_UPSTREAM_TIMEOUT_MS);

  return http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const urlPath = (req.url || '/').split('?')[0];
    const requestOrigin = req.headers.origin;

    // Enforce strict Origin allowlist whenever an Origin header is supplied by a browser
    if (requestOrigin && !isAllowedCorsOrigin(requestOrigin, env)) {
      sendJson(req, res, env, 403, {
        ok: false,
        error: {
          code: 'CORS_ORIGIN_DENIED',
          message: '拒绝来自未授权来源的跨域请求。',
        },
      });
      return;
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, buildCorsHeaders(req, env));
      res.end();
      return;
    }

    if (method === 'GET' && urlPath === '/api/health') {
      const hasServerKey = Boolean(env.LLM_API_KEY && env.LLM_API_KEY.trim().length > 0);
      sendJson(req, res, env, 200, {
        ok: true,
        service: 'peachcraft-llm-gateway',
        hasServerKey,
        mode: hasServerKey ? 'server_key' : 'byok_or_simulator',
        defaultModel: env.LLM_MODEL || 'gpt-4o-mini',
        baseUrl: env.LLM_BASE_URL || 'https://api.openai.com/v1',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (method === 'POST' && urlPath === '/api/llm/chat') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(req, res, env, err.statusCode || 400, {
          ok: false,
          error: {
            code: 'INVALID_JSON',
            message: err.message || 'Invalid JSON body',
          },
        });
        return;
      }

      const validationErr = validateChatRequest(body);
      if (validationErr) {
        sendJson(req, res, env, 400, {
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: validationErr,
          },
        });
        return;
      }

      const byok = body.byok && typeof body.byok === 'object' && !Array.isArray(body.byok)
        ? body.byok
        : {};
      const headerByokKey =
        typeof req.headers['x-byok-api-key'] === 'string'
          ? req.headers['x-byok-api-key'].trim()
          : '';
      const clientByokKey = String(byok.apiKey || headerByokKey || '').trim();
      const usingByok = clientByokKey.length > 0;

      // P0 Security Gate: NEVER allow client byok.baseUrl to redirect server's .env LLM_API_KEY!
      if (!usingByok && typeof byok.baseUrl === 'string' && byok.baseUrl.trim().length > 0) {
        sendJson(req, res, env, 400, {
          ok: false,
          error: {
            code: 'BYOK_BASE_URL_REQUIRES_KEY',
            message:
              '安全拦截：未提供 BYOK API Key 时禁止自定义 baseUrl（防止服务端 .env 密钥泄露）。',
          },
        });
        return;
      }

      const resolvedApiKey = usingByok ? clientByokKey : String(env.LLM_API_KEY || '').trim();

      if (!resolvedApiKey) {
        sendJson(req, res, env, 400, {
          ok: false,
          error: {
            code: 'NO_API_KEY',
            message:
              '未配置服务端 LLM_API_KEY，也未在请求中传入 BYOK Key。可在 .env 中配置 LLM_API_KEY，或在页面「模型配置」中填入 Key，或继续使用本地确定性模拟器。',
          },
        });
        return;
      }

      const candidateBaseUrl = usingByok
        ? byok.baseUrl || env.LLM_BASE_URL || 'https://api.openai.com/v1'
        : env.LLM_BASE_URL || 'https://api.openai.com/v1';

      const baseUrlCheck = validateBaseUrl(candidateBaseUrl, {
        isServerConfigured: !usingByok || !byok.baseUrl,
      });

      if (!baseUrlCheck.ok) {
        sendJson(req, res, env, 400, {
          ok: false,
          error: {
            code: 'INVALID_BASE_URL',
            message: baseUrlCheck.error,
          },
        });
        return;
      }

      const resolvedBaseUrl = baseUrlCheck.url;
      const resolvedModel = String(
        body.model || (usingByok ? byok.model : '') || env.LLM_MODEL || 'gpt-4o-mini',
      ).trim();
      const endpoint = resolvedBaseUrl.endsWith('/chat/completions')
        ? resolvedBaseUrl
        : `${resolvedBaseUrl}/chat/completions`;

      const upstreamPayload = {
        model: resolvedModel,
        messages: body.messages,
        temperature: typeof body.temperature === 'number' ? body.temperature : 0.75,
        max_tokens: typeof body.max_tokens === 'number' ? body.max_tokens : 600,
      };
      if (body.response_format && typeof body.response_format === 'object') {
        upstreamPayload.response_format = body.response_format;
      }

      const startedAt = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const upstreamRes = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resolvedApiKey}`,
          },
          body: JSON.stringify(upstreamPayload),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const latencyMs = Date.now() - startedAt;
        const text = await upstreamRes.text();
        let data = null;
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }

        if (!upstreamRes.ok) {
          const upstreamMsg =
            (data && typeof data?.error?.message === 'string' && data.error.message) ||
            (data && typeof data?.message === 'string' && data.message) ||
            `Upstream LLM responded with HTTP ${upstreamRes.status}`;
          sendJson(
            req,
            res,
            env,
            upstreamRes.status >= 400 && upstreamRes.status < 600 ? upstreamRes.status : 502,
            {
              ok: false,
              error: {
                code: 'UPSTREAM_LLM_ERROR',
                message: String(upstreamMsg),
                upstreamStatus: upstreamRes.status,
              },
              latencyMs,
            },
          );
          return;
        }

        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string') {
          sendJson(req, res, env, 502, {
            ok: false,
            error: {
              code: 'MALFORMED_UPSTREAM_RESPONSE',
              message: 'Upstream LLM response did not contain choices[0].message.content',
            },
            latencyMs,
          });
          return;
        }

        sendJson(req, res, env, 200, {
          ok: true,
          content,
          model: data.model || resolvedModel,
          providerMode: usingByok ? 'byok_proxy' : 'server_env',
          usage: data.usage || null,
          latencyMs,
        });
      } catch (err) {
        clearTimeout(timer);
        const latencyMs = Date.now() - startedAt;
        const isAbort = err && typeof err === 'object' && err.name === 'AbortError';
        sendJson(req, res, env, isAbort ? 504 : 502, {
          ok: false,
          error: {
            code: isAbort ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK_ERROR',
            message: isAbort
              ? `上游模型请求超时（超过 ${timeoutMs}ms）`
              : err instanceof Error
                ? err.message
                : 'Failed to connect to LLM upstream',
          },
          latencyMs,
        });
      }
      return;
    }

    sendJson(req, res, env, 404, {
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: `Route ${method} ${urlPath} not found`,
      },
    });
  });
}

// Start server when run directly via `node server/index.mjs`
const isEntryPoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntryPoint) {
  loadDotEnv();
  const port = Number(process.env.PORT || 8787);
  const server = createGatewayServer();
  server.listen(port, '127.0.0.1', () => {
    const hasKey = Boolean(process.env.LLM_API_KEY && process.env.LLM_API_KEY.trim());
    console.log(
      `[peachcraft-gateway] listening on http://127.0.0.1:${port} (server key: ${hasKey ? 'configured' : 'not set - BYOK/simulator available'})`,
    );
  });
}
