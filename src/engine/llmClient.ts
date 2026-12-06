import type {
  LlmConfig,
  LlmProviderMode,
  OpenAIMessage,
  ServerHealthInfo,
  TurnContextAudit,
  WorkDocument,
} from '../types/schema';

export interface LlmCallSuccess {
  ok: true;
  content: string;
  providerMode: LlmProviderMode;
  modelName: string;
  latencyMs: number;
}

export interface LlmCallFailure {
  ok: false;
  error: string;
  code: string;
  providerMode: LlmProviderMode;
  modelName: string;
  latencyMs: number;
}

export type LlmCallResult = LlmCallSuccess | LlmCallFailure;

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  mode: 'auto',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  apiKey: '',
};

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const STORAGE_KEY = 'peachcraft_llm_config_v1';

export function loadSavedLlmConfig(): LlmConfig {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { ...DEFAULT_LLM_CONFIG };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LLM_CONFIG };
    const parsed = JSON.parse(raw) as Partial<LlmConfig>;
    return {
      mode: parsed.mode === 'byok' || parsed.mode === 'simulator' || parsed.mode === 'auto'
        ? parsed.mode
        : 'auto',
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
        ? parsed.baseUrl.trim()
        : DEFAULT_LLM_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : DEFAULT_LLM_CONFIG.model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
    };
  } catch {
    return { ...DEFAULT_LLM_CONFIG };
  }
}

export function saveLlmConfig(config: LlmConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export async function checkServerHealth(): Promise<ServerHealthInfo> {
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
    return {
      reachable: false,
      hasServerKey: false,
      defaultModel: DEFAULT_LLM_CONFIG.model,
      baseUrl: DEFAULT_LLM_CONFIG.baseUrl,
    };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('/api/health', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return {
        reachable: false,
        hasServerKey: false,
        defaultModel: DEFAULT_LLM_CONFIG.model,
        baseUrl: DEFAULT_LLM_CONFIG.baseUrl,
      };
    }
    const text = await res.text();
    let data: {
      ok?: boolean;
      hasServerKey?: boolean;
      defaultModel?: string;
      baseUrl?: string;
    } = {};
    try {
      data = JSON.parse(text);
    } catch {
      return {
        reachable: false,
        hasServerKey: false,
        defaultModel: DEFAULT_LLM_CONFIG.model,
        baseUrl: DEFAULT_LLM_CONFIG.baseUrl,
      };
    }
    return {
      reachable: Boolean(data.ok),
      hasServerKey: Boolean(data.hasServerKey),
      defaultModel: data.defaultModel || DEFAULT_LLM_CONFIG.model,
      baseUrl: data.baseUrl || DEFAULT_LLM_CONFIG.baseUrl,
    };
  } catch {
    return {
      reachable: false,
      hasServerKey: false,
      defaultModel: DEFAULT_LLM_CONFIG.model,
      baseUrl: DEFAULT_LLM_CONFIG.baseUrl,
    };
  }
}

export function resolveEffectiveProviderMode(
  config: LlmConfig,
  serverHealth: ServerHealthInfo,
): { mode: LlmProviderMode; modelName: string } {
  if (config.mode === 'simulator') {
    return { mode: 'simulator', modelName: 'local-deterministic-simulator' };
  }
  if (config.apiKey.trim().length > 0) {
    return {
      mode: serverHealth.reachable ? 'byok_proxy' : 'byok_direct',
      modelName: config.model || DEFAULT_LLM_CONFIG.model,
    };
  }
  if (config.mode === 'auto' && serverHealth.reachable && serverHealth.hasServerKey) {
    return {
      mode: 'server_env',
      modelName: serverHealth.defaultModel || config.model || DEFAULT_LLM_CONFIG.model,
    };
  }
  return { mode: 'simulator', modelName: 'local-deterministic-simulator' };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function callRealLlm(
  messages: OpenAIMessage[],
  config: LlmConfig,
  serverHealth: ServerHealthInfo,
  options?: {
    temperature?: number;
    maxTokens?: number;
    responseFormatJson?: boolean;
    timeoutMs?: number;
  },
): Promise<LlmCallResult> {
  const effective = resolveEffectiveProviderMode(config, serverHealth);
  const startedAt = Date.now();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  if (effective.mode === 'simulator') {
    return {
      ok: false,
      code: 'SIMULATOR_ONLY',
      error: '当前未配置真实模型 Key，系统处于本地确定性模拟器模式。',
      providerMode: 'simulator',
      modelName: 'local-deterministic-simulator',
      latencyMs: 0,
    };
  }

  // Prefer backend gateway proxy when reachable (avoids browser CORS issues & protects .env key)
  if (effective.mode === 'server_env' || effective.mode === 'byok_proxy') {
    try {
      const payload: Record<string, unknown> = {
        messages,
        model: effective.modelName,
        temperature: options?.temperature ?? 0.78,
        max_tokens: options?.maxTokens ?? 500,
      };
      if (options?.responseFormatJson) {
        payload.response_format = { type: 'json_object' };
      }
      if (effective.mode === 'byok_proxy') {
        payload.byok = {
          apiKey: config.apiKey.trim(),
          baseUrl: config.baseUrl.trim() || DEFAULT_LLM_CONFIG.baseUrl,
          model: config.model.trim() || DEFAULT_LLM_CONFIG.model,
        };
      }

      const res = await fetchWithTimeout(
        '/api/llm/chat',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        timeoutMs,
      );

      const rawText = await res.text();
      let data: {
        ok?: boolean;
        content?: string;
        model?: string;
        providerMode?: LlmProviderMode;
        latencyMs?: number;
        error?: { code?: string; message?: string };
      } | null = null;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }

      if (!data) {
        return {
          ok: false,
          code: `PROXY_NON_JSON_${res.status}`,
          error: `本地代理网关 /api/llm/chat 返回非 JSON 响应 (HTTP ${res.status})，请确认 server/index.mjs 已启动。`,
          providerMode: effective.mode,
          modelName: effective.modelName,
          latencyMs: Date.now() - startedAt,
        };
      }

      if (!res.ok || !data.ok || typeof data.content !== 'string') {
        return {
          ok: false,
          code: data.error?.code || `HTTP_${res.status}`,
          error: data.error?.message || `模型网关返回错误 HTTP ${res.status}`,
          providerMode: effective.mode,
          modelName: effective.modelName,
          latencyMs: data.latencyMs ?? Date.now() - startedAt,
        };
      }

      return {
        ok: true,
        content: data.content.trim(),
        providerMode: data.providerMode || effective.mode,
        modelName: data.model || effective.modelName,
        latencyMs: data.latencyMs ?? Date.now() - startedAt,
      };
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        return {
          ok: false,
          code: 'TIMEOUT',
          error: `模型代理请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒），请检查网络或重试。`,
          providerMode: effective.mode,
          modelName: effective.modelName,
          latencyMs: Date.now() - startedAt,
        };
      }
      // If local server proxy isn't reachable while BYOK key is set, attempt direct browser fetch below
      if (!config.apiKey.trim()) {
        return {
          ok: false,
          code: 'GATEWAY_UNREACHABLE',
          error: err instanceof Error ? err.message : '无法连接本地 /api/llm/chat 网关',
          providerMode: effective.mode,
          modelName: effective.modelName,
          latencyMs: Date.now() - startedAt,
        };
      }
    }
  }

  // Direct browser BYOK call (for static GitHub Pages hosting with CORS-friendly providers)
  const base = (config.baseUrl || DEFAULT_LLM_CONFIG.baseUrl).trim().replace(/\/+$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  try {
    const body: Record<string, unknown> = {
      model: config.model || DEFAULT_LLM_CONFIG.model,
      messages,
      temperature: options?.temperature ?? 0.78,
      max_tokens: options?.maxTokens ?? 500,
    };
    if (options?.responseFormatJson) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        body: JSON.stringify(body),
      },
      timeoutMs,
    );

    const text = await res.text();
    let parsed: {
      choices?: Array<{ message?: { content?: string } }>;
      model?: string;
      error?: { message?: string };
    } = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        code: `HTTP_${res.status}`,
        error: parsed.error?.message || `上游接口返回 HTTP ${res.status}`,
        providerMode: 'byok_direct',
        modelName: config.model || DEFAULT_LLM_CONFIG.model,
        latencyMs: Date.now() - startedAt,
      };
    }

    const content = parsed.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      return {
        ok: false,
        code: 'EMPTY_RESPONSE',
        error: '模型未返回有效的文本回复内容。',
        providerMode: 'byok_direct',
        modelName: config.model || DEFAULT_LLM_CONFIG.model,
        latencyMs: Date.now() - startedAt,
      };
    }

    return {
      ok: true,
      content: content.trim(),
      providerMode: 'byok_direct',
      modelName: parsed.model || config.model || DEFAULT_LLM_CONFIG.model,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_OR_CORS',
      error: isAbort
        ? `直连模型接口超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`
        : err instanceof Error
          ? `直连失败（可能受浏览器 CORS 限制，建议本地 npm run dev 通过代理转发）：${err.message}`
          : '直连模型接口失败',
      providerMode: 'byok_direct',
      modelName: config.model || DEFAULT_LLM_CONFIG.model,
      latencyMs: Date.now() - startedAt,
    };
  }
}

/**
 * Deterministic, ultra-immersive local character simulator.
 * Strictly reads `audit.runtimeStateSnapshot` and `audit.matchedWorldbookIds` so
 * reviewers immediately feel BOTH living-room state transfer AND Worldbook HIT vs MISS.
 */
export function simulateCharacterReply(doc: WorkDocument, audit: TurnContextAudit): string {
  const state = audit.runtimeStateSnapshot;
  const input = audit.userInput.trim();
  const hitSecret = audit.matchedWorldbookIds.includes('wb_after_stream_secret');
  const hitFlatRules = audit.matchedWorldbookIds.includes('wb_shared_flat_rules');
  const customHitEntries = audit.worldbookEvaluations.filter(
    (w) => w.hit && w.entryId !== 'wb_after_stream_secret' && w.entryId !== 'wb_shared_flat_rules',
  );

  // Generic custom work character fallback
  if (doc.character.id !== 'char_suwan') {
    const wbHint = customHitEntries[0]
      ? `（我刚好想起「${customHitEntries[0].title}」这件事呢）`
      : '';
    const stateNotes = Object.entries(state)
      .filter(([, v]) => v === true)
      .map(([k]) => k);
    const stateCue = stateNotes.length > 0 ? `刚才你在场景里的动作（${stateNotes.join('、')}）我都留意到了。` : '';
    return `${wbHint}${stateCue}你说的「${input.slice(0, 28)}」我收到了！今晚正好有空，我们可以顺着刚刚的氛围接着聊下去。`;
  }

  const snackPlaced = state.snackPlaced === true;
  const lampDimmed = state.lampDimmed === true;
  const doorPeeked = state.doorPeeked === true;

  if (hitSecret && snackPlaced) {
    const lampClause = lampDimmed
      ? '连客厅落地灯都帮我调成了柔光，你这人也太细心了吧……'
      : '客厅暖灯照在茶几上看着就超治愈！';
    return `（从门缝里探出半个脑袋，眼睛瞬间亮了起来）等等——你居然真在茶几上放了海盐焦糖布丁和热牛奶？！${lampClause}说好啊，我只偷偷吃两口，千万别告诉我直播间榜一大哥，我平时人设可是“自律不吃夜宵”的……要不要一起窝沙发上看十分钟夜景？`;
  }

  if (hitSecret && !snackPlaced) {
    return `（发来一个捂脸害羞的表情）嘘——小声点啦！在直播间我还嘴硬说自己自律从不碰夜宵呢，其实每次凌晨下播最想偷吃海盐焦糖布丁配热牛奶了……你要是真去客厅茶几放一份，我发誓只吃两口，绝对不让水友知道！`;
  }

  if (customHitEntries.length > 0) {
    const top = customHitEntries[0];
    return `（轻轻眨了眨眼，嘴角弯了起来）咦，你怎么突然提起「${top.matchedKeywords.join('、') || top.title}」呀？既然你都猜中这个隐藏设定了，那今晚下播后我就只对你一个人说实话好了～`;
  }

  if (hitFlatRules) {
    return `哈哈说到合租约定，我可一直有乖乖遵守呀——晚十一点后进出走廊都放轻脚步，周日值日也没赖过账！对了，门口鞋柜顶上的小陶碗里好像还有你下午的快递单，别忘拿啦。`;
  }

  if (snackPlaced) {
    const lampNote = lampDimmed ? '而且我刚探头看了一眼，你把落地灯调得暖暖的超舒服。' : '';
    if (/游戏|赢|上分|排位|直播/i.test(input)) {
      return `最后那把居然惊险翻盘了，弹幕刷得我手都在抖哈哈哈！对了，我刚出房门就闻到客厅茶几飘过来的甜香了，你悄悄放了夜宵在那儿对不对？${lampNote}等我换双拖鞋马上出来！`;
    }
    if (/天气|起床|几点|明天|睡/i.test(input)) {
      return `明天我打算睡到十一点再自然醒，天气好的话顺便把窗帘拉开晒晒太阳～不过现在先不急着睡啦，我刚看见客厅茶几上摆着你留的夜宵呢，${lampNote}谢谢室友投喂！`;
    }
    return `（轻手轻脚推开房门，手机屏幕还亮着）刚摘下耳机就听见客厅动静了，原来是你悄悄在茶几上给我留了夜宵呀！${lampNote}怎么这么会照顾人，我现在过去还来得及趁热吃吧？`;
  }

  if (doorPeeked) {
    return `（发来一个小猫探头表情）刚才我就觉得门缝外面好像有脚步声，果然是你路过！我刚把耳机挂好、关掉补光灯，正在纠结要不要出去客厅透透气呢。`;
  }

  if (lampDimmed) {
    return `咦，刚从门缝看见客厅灯光变暗了一点，是你把落地灯调成暖光了吗？刚对着补光灯看了一晚上，这样柔和多了，谢啦～`;
  }

  if (/游戏|赢|排位|直播|弹幕/i.test(input)) {
    return `今晚最后那把勉强赢下来啦，弹幕一直在起哄让我加播半小时，幸好我果断溜了哈哈。你今晚忙完没有，怎么这个点也还醒着？`;
  }

  if (/天气|起床|几点|明天|上午/i.test(input)) {
    return `明天上午要是出太阳的话，我大概十点半左右起床吧，正好把客厅窗户开一会儿通风。你明天要早起吗？别熬太晚啦～`;
  }

  if (/嗓子|累|辛苦|早点睡|喝水/i.test(input)) {
    return `嘿嘿谢谢关心呀，确实有点累，不过唱完最后那首晚安曲还挺解压的。待会儿喝杯温水我就准备休息啦，合租有你在总觉得挺安心的。`;
  }

  return `（揉了揉眼睛，笑着打字）嗯嗯刚下播整个人一下松懈下来了，脑子都转得慢半拍。你要是还没困的话，我们可以随便聊两句，或者去客厅坐会儿？`;
}

export async function executeChatTurnWithLlm(
  doc: WorkDocument,
  audit: TurnContextAudit,
  config: LlmConfig,
  serverHealth: ServerHealthInfo,
): Promise<LlmCallResult> {
  const effective = resolveEffectiveProviderMode(config, serverHealth);

  if (effective.mode === 'simulator') {
    const started = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 260));
    const reply = simulateCharacterReply(doc, audit);
    return {
      ok: true,
      content: reply,
      providerMode: 'simulator',
      modelName: 'local-deterministic-simulator',
      latencyMs: Date.now() - started,
    };
  }

  return callRealLlm(audit.openaiMessagesPayload, config, serverHealth, {
    temperature: 0.78,
    maxTokens: 420,
  });
}

export async function pingLlmConnection(
  config: LlmConfig,
  serverHealth: ServerHealthInfo,
): Promise<LlmCallResult> {
  return callRealLlm(
    [
      { role: 'system', content: 'You are a connectivity test endpoint. Reply briefly with "OK".' },
      { role: 'user', content: 'Ping check: please reply OK.' },
    ],
    config,
    serverHealth,
    { temperature: 0, maxTokens: 16, timeoutMs: 12_000 },
  );
}
