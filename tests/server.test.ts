import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
// @ts-expect-error ESM JS server module
import { createGatewayServer } from '../server/index.mjs';

describe('Node.js LLM Gateway Server Security & Behavior (server/index.mjs)', () => {
  let byokOnlyServer: http.Server;
  let byokOnlyUrl: string;
  let envKeyServer: http.Server;
  let envKeyUrl: string;
  let envServerFetchCalls: Array<{ url: string; auth: string }> = [];

  beforeAll(async () => {
    const mockFetch: typeof fetch = async (url, init) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      const headers = (init?.headers || {}) as Record<string, string>;
      envServerFetchCalls.push({
        url: String(url),
        auth: headers.Authorization || '',
      });
      return new Response(
        JSON.stringify({
          model: parsed.model || 'mock-model',
          choices: [
            {
              message: {
                role: 'assistant',
                content: '（模拟上游响应）茶几上的热牛奶我看到啦！',
              },
            },
          ],
          usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    byokOnlyServer = createGatewayServer({
      env: { LLM_MODEL: 'gpt-4o-mini', LLM_BASE_URL: 'https://api.openai.com/v1' },
      fetchImpl: mockFetch,
    });

    envKeyServer = createGatewayServer({
      env: {
        LLM_API_KEY: 'sk-server-secret-do-not-exfil',
        LLM_MODEL: 'local-qwen',
        LLM_BASE_URL: 'http://127.0.0.1:11434/v1',
      },
      fetchImpl: mockFetch,
    });

    await Promise.all([
      new Promise<void>((resolve) => byokOnlyServer.listen(0, '127.0.0.1', () => resolve())),
      new Promise<void>((resolve) => envKeyServer.listen(0, '127.0.0.1', () => resolve())),
    ]);

    byokOnlyUrl = `http://127.0.0.1:${(byokOnlyServer.address() as AddressInfo).port}`;
    envKeyUrl = `http://127.0.0.1:${(envKeyServer.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((resolve, reject) =>
        byokOnlyServer.close((err) => (err ? reject(err) : resolve())),
      ),
      new Promise<void>((resolve, reject) =>
        envKeyServer.close((err) => (err ? reject(err) : resolve())),
      ),
    ]);
  });

  it('GET /api/health responds 200 with server metadata', async () => {
    const res = await fetch(`${byokOnlyUrl}/api/health`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; hasServerKey: boolean; mode: string };
    expect(data.ok).toBe(true);
    expect(data.hasServerKey).toBe(false);
    expect(data.mode).toBe('byok_or_simulator');
  });

  it('POST /api/llm/chat rejects malformed JSON and empty messages with 400', async () => {
    const badJsonRes = await fetch(`${byokOnlyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJsonRes.status).toBe(400);

    const emptyMsgRes = await fetch(`${byokOnlyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [] }),
    });
    expect(emptyMsgRes.status).toBe(400);
    const errBody = (await emptyMsgRes.json()) as { ok: boolean; error: { code: string } };
    expect(errBody.ok).toBe(false);
    expect(errBody.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/llm/chat returns NO_API_KEY when neither .env nor BYOK key is set', async () => {
    const res = await fetch(`${byokOnlyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: '你好苏晚' }],
      }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('NO_API_KEY');
  });

  it('POST /api/llm/chat forwards valid HTTPS BYOK request and returns assistant content', async () => {
    const res = await fetch(`${byokOnlyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: '茶几上留了夜宵' }],
        byok: {
          apiKey: 'sk-test-never-logged',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
        },
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      content: string;
      providerMode: string;
    };
    expect(body.ok).toBe(true);
    expect(body.providerMode).toBe('byok_proxy');
    expect(body.content).toContain('热牛奶');
  });

  it('P0-1.1 Security: blocks .env LLM_API_KEY exfiltration via untrusted byok.baseUrl without byok.apiKey', async () => {
    envServerFetchCalls = [];
    const res = await fetch(`${envKeyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'steal key' }],
        byok: {
          baseUrl: 'https://attacker.example/v1',
        },
      }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('BYOK_BASE_URL_REQUIRES_KEY');
    expect(envServerFetchCalls).toHaveLength(0);
  });

  it('P0-1.1 Server .env mode works cleanly with operator-configured local LLM_BASE_URL', async () => {
    envServerFetchCalls = [];
    const res = await fetch(`${envKeyUrl}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: '你好' }],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; providerMode: string };
    expect(body.ok).toBe(true);
    expect(body.providerMode).toBe('server_env');
    expect(envServerFetchCalls[0]?.url).toBe('http://127.0.0.1:11434/v1/chat/completions');
  });

  it('P0-1.2 Security: blocks SSRF targets, private IPs, localhost, non-HTTPS, and embedded creds on BYOK baseUrl', async () => {
    const badUrls = [
      'http://169.254.169.254/latest/meta-data',
      'https://169.254.169.254/v1',
      'https://metadata.google.internal/v1',
      'https://127.0.0.1:8080/v1',
      'https://localhost:3000/v1',
      'https://10.0.0.5/v1',
      'https://172.16.0.10/v1',
      'https://192.168.1.50/v1',
      'https://[::1]/v1',
      'https://0.0.0.0/v1',
      'https://user:pass@api.openai.com/v1',
      'http://api.openai.com/v1',
    ];

    for (const badUrl of badUrls) {
      const res = await fetch(`${byokOnlyUrl}/api/llm/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'test' }],
          byok: { apiKey: 'sk-test', baseUrl: badUrl },
        }),
      });
      expect(res.status, `Expected 400 for SSRF URL ${badUrl}`).toBe(400);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('INVALID_BASE_URL');
    }
  });

  it('P0-1.3 Security: enforces strict localhost CORS allowlist and rejects untrusted external Origins', async () => {
    const badOriginRes = await fetch(`${envKeyUrl}/api/health`, {
      headers: { Origin: 'https://evil-phishing.example' },
    });
    expect(badOriginRes.status).toBe(403);
    expect(badOriginRes.headers.get('access-control-allow-origin')).toBeNull();

    const goodOriginRes = await fetch(`${envKeyUrl}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    expect(goodOriginRes.status).toBe(200);
    expect(goodOriginRes.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });

  it('P1-1 Reliability: aborts hanging upstream LLM fetch with 504 UPSTREAM_TIMEOUT', async () => {
    const hangingFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      });

    const timeoutServer: http.Server = createGatewayServer({
      env: { LLM_API_KEY: 'sk-test', LLM_BASE_URL: 'https://api.openai.com/v1' },
      fetchImpl: hangingFetch,
      timeoutMs: 40,
    });

    await new Promise<void>((resolve) => timeoutServer.listen(0, '127.0.0.1', () => resolve()));
    const url = `http://127.0.0.1:${(timeoutServer.address() as AddressInfo).port}`;

    try {
      const res = await fetch(`${url}/api/llm/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }),
      });
      expect(res.status).toBe(504);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('UPSTREAM_TIMEOUT');
    } finally {
      await new Promise<void>((resolve, reject) =>
        timeoutServer.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
