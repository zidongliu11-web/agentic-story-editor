import React, { useState } from 'react';
import { CheckCircle2, Cpu, ShieldCheck, Wifi, X, XCircle } from 'lucide-react';
import { pingLlmConnection } from '../engine/llmClient';
import type { LlmConfig, ServerHealthInfo } from '../types/schema';

interface ModelSettingsModalProps {
  config: LlmConfig;
  serverHealth: ServerHealthInfo;
  onSave: (next: LlmConfig) => void;
  onClose: () => void;
}

const PROVIDER_PRESETS = [
  {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  {
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
  },
];

export const ModelSettingsModal: React.FC<ModelSettingsModalProps> = ({
  config,
  serverHealth,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<LlmConfig>({ ...config });
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);

  const handlePing = async () => {
    setPinging(true);
    setPingResult(null);
    const res = await pingLlmConnection(draft, serverHealth);
    setPinging(false);
    if (res.ok) {
      setPingResult({
        ok: true,
        message: `连通成功！模型 ${res.modelName} 回复：「${res.content}」`,
        latencyMs: res.latencyMs,
      });
    } else {
      setPingResult({
        ok: false,
        message: `${res.code}: ${res.error}`,
        latencyMs: res.latencyMs,
      });
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="模型网关配置">
      <div className="modal-dialog">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <Cpu size={16} color="#a78bfa" />
            <span>模型接口与运行模式配置</span>
          </div>
          <button type="button" className="studio-btn sm" onClick={onClose} aria-label="关闭">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {/* Server gateway health status */}
          <div className="entity-card">
            <div className="entity-row">
              <span className="entity-title">
                <Wifi size={13} color={serverHealth.reachable ? '#10b981' : '#f59e0b'} />
                <span>后端代理网关 (/api/llm/chat)</span>
              </span>
              <span className={`chip ${serverHealth.reachable ? 'green' : 'amber'}`}>
                {serverHealth.reachable
                  ? serverHealth.hasServerKey
                    ? '在线 · 已配置 .env Key'
                    : '在线 · 支持 BYOK 转发'
                  : '静态直连模式（未启动本地代理）'}
              </span>
            </div>
            <div className="entity-sub">
              本地 <code>npm run dev</code> 启动时由 <code>server/index.mjs</code> 安全转发；静态部署（如 GitHub Pages）下支持填入 BYOK Key 浏览器直连，未填 Key 则运行全功能本地确定性模拟器。
            </div>
          </div>

          {/* Mode Selector */}
          <div className="form-field">
            <label className="form-label">推理模式</label>
            <select
              className="form-input"
              value={draft.mode}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  mode: e.target.value as LlmConfig['mode'],
                })
              }
            >
              <option value="auto">自动选择（优先 BYOK / 服务端 .env，否则本地模拟器）</option>
              <option value="byok">使用下方 OpenAI 兼容 API Key (BYOK)</option>
              <option value="simulator">强制使用本地确定性模拟器（零费用离线演示）</option>
            </select>
          </div>

          {/* Quick Provider Presets */}
          <div className="form-field">
            <label className="form-label">常用 OpenAI 兼容服务快捷填充</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className="studio-btn sm"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      mode: 'byok',
                      baseUrl: p.baseUrl,
                      model: p.model,
                    })
                  }
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label className="form-label">Base URL</label>
            <input
              className="form-input mono"
              placeholder="https://api.openai.com/v1"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            />
          </div>

          <div className="form-field">
            <label className="form-label">Model 名称</label>
            <input
              className="form-input mono"
              placeholder="gpt-4o-mini / deepseek-chat"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
            />
          </div>

          <div className="form-field">
            <label className="form-label">
              <span>API Key（可选 · 仅存于本地浏览器）</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: '#10b981' }}>
                <ShieldCheck size={11} /> 后端绝不打印日志
              </span>
            </label>
            <input
              type="password"
              className="form-input mono"
              placeholder="sk-..."
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            />
          </div>

          {/* Ping test result */}
          {pingResult && (
            <div
              className={`gate-row ${pingResult.ok ? 'pass' : 'fail'}`}
              style={{ alignItems: 'center' }}
            >
              {pingResult.ok ? (
                <CheckCircle2 size={15} color="#10b981" />
              ) : (
                <XCircle size={15} color="#ef4444" />
              )}
              <div style={{ fontSize: '11.5px' }}>
                {pingResult.message}
                {pingResult.latencyMs !== undefined && ` (${pingResult.latencyMs}ms)`}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="studio-btn"
            disabled={pinging}
            onClick={handlePing}
          >
            {pinging ? '正在测试连通性…' : '一键 Ping 测试'}
          </button>
          <button type="button" className="studio-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="studio-btn primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            保存配置
          </button>
        </div>
      </div>
    </div>
  );
};
