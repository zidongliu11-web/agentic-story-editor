import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  FileJson,
  History,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { AGENT_PRESETS, type AgentPresetDef } from '../engine/agentOrchestrator';
import { describePatchOp } from '../engine/patchEngine';
import type {
  PatchProposal,
  ProposalRecoveryStrategy,
  TurnContextAudit,
  ValidationResult,
  WorkDocument,
  WorkVersionRecord,
} from '../types/schema';

interface CopilotRailProps {
  activeTab: 'agent' | 'context';
  onChangeTab: (tab: 'agent' | 'context') => void;
  doc: WorkDocument;
  versions: WorkVersionRecord[];
  instruction: string;
  onChangeInstruction: (val: string) => void;
  isPlanning: boolean;
  plannerError: { code: string; message: string; rawPreview?: string } | null;
  proposal: PatchProposal | null;
  validation: ValidationResult | null;
  onRunPreset: (preset: AgentPresetDef) => void;
  onRunCustomInstruction: () => void;
  onRetryRealLlmPlanner: () => void;
  onFallbackBuiltInPlanner: () => void;
  onDismissPlannerError: () => void;
  onApproveProposal: () => void;
  onRejectProposal: () => void;
  onRecoverProposal: (strategy: ProposalRecoveryStrategy) => void;
  onSelectVersion: (versionId: string) => void;
  audits: TurnContextAudit[];
  selectedTurnId: string | null;
  onSelectTurnId: (turnId: string) => void;
}

export const CopilotRail: React.FC<CopilotRailProps> = ({
  activeTab,
  onChangeTab,
  doc,
  versions,
  instruction,
  onChangeInstruction,
  isPlanning,
  plannerError,
  proposal,
  validation,
  onRunPreset,
  onRunCustomInstruction,
  onRetryRealLlmPlanner,
  onFallbackBuiltInPlanner,
  onDismissPlannerError,
  onApproveProposal,
  onRejectProposal,
  onRecoverProposal,
  onSelectVersion,
  audits,
  selectedTurnId,
  onSelectTurnId,
}) => {
  const [showRawJson, setShowRawJson] = useState(false);
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const [copied, setCopied] = useState(false);

  const activeAudit =
    (selectedTurnId ? audits.find((a) => a.turnId === selectedTurnId) : undefined) ||
    audits[audits.length - 1] ||
    null;

  const step1State = proposal ? 'done' : isPlanning ? 'active' : '';
  const step2State = proposal ? 'done' : isPlanning ? 'active' : '';
  const step3State = validation
    ? validation.valid
      ? 'done'
      : 'fail'
    : isPlanning
      ? 'active'
      : '';
  const step4State = validation?.valid ? 'active' : '';

  const handleCopyPayload = async () => {
    if (!activeAudit) return;
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(activeAudit.openaiMessagesPayload, null, 2),
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in headless mode
    }
  };

  return (
    <aside className="copilot-pane" aria-label="AI 助手与上下文审计">
      <div className="copilot-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'agent'}
          className={`copilot-tab ${activeTab === 'agent' ? 'active' : ''}`}
          onClick={() => onChangeTab('agent')}
        >
          <Bot size={14} />
          <span>Agent 编辑链路</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'context'}
          className={`copilot-tab ${activeTab === 'context' ? 'active' : ''}`}
          onClick={() => onChangeTab('context')}
        >
          <FileJson size={14} />
          <span>当轮上下文检视器</span>
          {audits.length > 0 && (
            <span className="chip purple tabular" style={{ padding: '0 6px' }}>
              {audits.length}
            </span>
          )}
        </button>
      </div>

      <div className="copilot-body">
        {/* ==================== TAB 1: Agent Edit Pipeline ==================== */}
        {activeTab === 'agent' && (
          <>
            {/* 4-Stage Pipeline Indicator */}
            <div className="stepper-strip">
              <div className={`step-chip ${step1State}`}>① 定位目标</div>
              <div className={`step-chip ${step2State}`}>② 生成补丁</div>
              <div className={`step-chip ${step3State}`}>③ 四级校验</div>
              <div className={`step-chip ${step4State}`}>④ 原子提交</div>
            </div>

            {/* 5 One-Click Reviewer Presets */}
            <div className="section-card">
              <div className="section-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Sparkles size={13} color="#a78bfa" />
                  <span>一键演示全链路（含 2 类门禁拦截）</span>
                </span>
                <span className="chip mono">当前 {doc.versionId}</span>
              </div>

              <div className="preset-grid">
                {AGENT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`preset-card-btn tone-${preset.tone}`}
                    disabled={isPlanning}
                    onClick={() => onRunPreset(preset)}
                    title={preset.instruction}
                  >
                    <div className="preset-card-head">
                      <span>{preset.shortLabel}</span>
                      <span className="chip mono" style={{ fontSize: '9.5px', padding: '1px 5px' }}>
                        {preset.recommendedVersion}
                      </span>
                    </div>
                    <div className="preset-card-desc">{preset.description}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Freeform Author Instruction Composer */}
            <div className="section-card">
              <div className="section-title">
                <span>创作者自然语言指令</span>
                <span className="chip">白名单：character / opening / pages / actions / worldbook</span>
              </div>
              <textarea
                className="form-textarea"
                style={{ minHeight: '64px' }}
                placeholder="例如：「新增深夜阳台场景并加点亮串灯动作」「新增一条关于吉他的世界书」或测试越界拦截：「直接清空 runtimeSession 聊天记录」"
                value={instruction}
                onChange={(e) => onChangeInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    onRunCustomInstruction();
                  }
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                  支持 ⌘+Enter 提交 · 仅提议结构化 PatchOp[]
                </span>
                <button
                  type="button"
                  className="studio-btn primary sm"
                  disabled={isPlanning || !instruction.trim()}
                  onClick={onRunCustomInstruction}
                >
                  <Sparkles size={12} />
                  <span>{isPlanning ? '正在定位并生成补丁…' : '生成补丁提案'}</span>
                </button>
              </div>
            </div>

            {/* Loading Skeleton while Planning */}
            {isPlanning && (
              <div className="section-card">
                <div className="section-title">
                  <span>Agent 正在分析 {doc.versionId} 作品结构并构建 PatchProposal…</span>
                </div>
                <div className="entity-sub">
                  正在执行：TargetLocator 定位 → 受限白名单 PatchOp 规划 → 四级门禁校验
                </div>
              </div>
            )}

            {/* Real-LLM Planner Error Diagnostic (no silent fallback!) */}
            {plannerError && !isPlanning && (
              <div className="section-card error-accent" role="alert">
                <div className="section-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fca5a5' }}>
                    <AlertTriangle size={14} />
                    <span>真实模型补丁规划失败</span>
                  </span>
                  <span className="chip red mono">{plannerError.code}</span>
                </div>
                <div style={{ fontSize: '11.5px', color: '#fecaca', lineHeight: 1.5 }}>
                  {plannerError.message}
                </div>
                {plannerError.rawPreview && (
                  <pre className="code-block" style={{ maxHeight: '110px' }}>
                    {plannerError.rawPreview}
                  </pre>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  <button
                    type="button"
                    className="studio-btn sm primary"
                    onClick={onRetryRealLlmPlanner}
                  >
                    <RefreshCw size={11} />
                    <span>重试真实模型</span>
                  </button>
                  <button
                    type="button"
                    className="studio-btn sm warn"
                    onClick={onFallbackBuiltInPlanner}
                  >
                    <Wrench size={11} />
                    <span>改用内置规划器生成</span>
                  </button>
                  <button
                    type="button"
                    className="studio-btn sm"
                    onClick={onDismissPlannerError}
                  >
                    关闭
                  </button>
                </div>
              </div>
            )}

            {/* Active Proposal Review: Target Locator + Diff + 4 Validation Gates */}
            {proposal && validation && !isPlanning && (
              <>
                {/* Target Locator Box */}
                <div className="section-card">
                  <div className="section-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <Crosshair size={13} color="#38bdf8" />
                      <span>定位目标 (Target Locator)</span>
                    </span>
                    <span className="chip blue">{proposal.locatedTargets.length} 处</span>
                  </div>
                  {proposal.locatedTargets.map((loc, idx) => (
                    <div key={idx} className="locator-item">
                      <div className="entity-row">
                        <span className="mono" style={{ fontSize: '11px', color: '#7dd3fc' }}>
                          {loc.path}
                        </span>
                        <span
                          className={`chip ${loc.entityKind === 'forbidden' ? 'red' : 'purple'}`}
                        >
                          {loc.entityKind}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                        {loc.label} — {loc.reason}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Patch Diff & 4 Validation Gates */}
                <div
                  className={`section-card ${
                    validation.valid
                      ? 'pass-accent'
                      : validation.issues.some((i) => i.code === 'STALE_BASE_VERSION')
                        ? 'warn-accent'
                        : 'error-accent'
                  }`}
                >
                  <div className="section-title">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      {validation.valid ? (
                        <ShieldCheck size={14} color="#10b981" />
                      ) : (
                        <ShieldAlert size={14} color="#ef4444" />
                      )}
                      <span>
                        {validation.valid ? '补丁 Diff 预览 · 全部门禁通过' : '补丁被校验门禁拦截'}
                      </span>
                    </span>
                    <span className="chip mono">base: {proposal.baseVersionId}</span>
                  </div>

                  <div style={{ fontSize: '11.5px', color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {proposal.summary}
                  </div>

                  {/* Structured PatchOp Diff list */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {proposal.ops.map((op) => {
                      const diff = describePatchOp(op, doc);
                      return (
                        <div key={op.opId} className="diff-op-item">
                          <div className="entity-row">
                            <span
                              className={`chip ${
                                diff.tone === 'add'
                                  ? 'green'
                                  : diff.tone === 'danger'
                                    ? 'red'
                                    : diff.tone === 'remove'
                                      ? 'amber'
                                      : 'purple'
                              }`}
                            >
                              {diff.badge}
                            </span>
                            <span className="mono" style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                              {diff.path}
                            </span>
                          </div>
                          <div style={{ fontSize: '11px', color: '#e2e8f0' }}>{diff.description}</div>
                          {diff.beforeText && (
                            <div style={{ fontSize: '10.5px', color: '#fca5a5' }}>
                              − {diff.beforeText}
                            </div>
                          )}
                          {diff.afterText && (
                            <div style={{ fontSize: '10.5px', color: '#86efac' }}>
                              + {diff.afterText}
                            </div>
                          )}
                          {diff.reusedActionId && (
                            <div>
                              <span className="chip green">
                                ♻️ 动作定义零损复用：{diff.reusedActionId}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* 4 Validation Gates Matrix */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '2px' }}>
                    {validation.gates.map((gate) => (
                      <div key={gate.id} className={`gate-row ${gate.passed ? 'pass' : 'fail'}`}>
                        {gate.passed ? (
                          <CheckCircle2 size={14} color="#10b981" style={{ flexShrink: 0, marginTop: '1px' }} />
                        ) : (
                          <XCircle size={14} color="#ef4444" style={{ flexShrink: 0, marginTop: '1px' }} />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                          <strong style={{ fontSize: '11px', color: gate.passed ? '#a7f3d0' : '#fecaca' }}>
                            {gate.label}
                          </strong>
                          <span style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                            {gate.detail}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Exact Failure Diagnostics + Playable-Version Intact Guarantee + Recovery */}
                  {!validation.valid && (
                    <div
                      style={{
                        padding: '9px 10px',
                        borderRadius: '8px',
                        background: 'rgba(239, 68, 68, 0.10)',
                        border: '1px solid rgba(239, 68, 68, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, color: '#fca5a5', fontSize: '11.5px' }}>
                          <AlertTriangle size={13} />
                          <span>校验失败诊断 ({validation.issues.length} 项)</span>
                        </span>
                        <span className="chip green">🛡️ 当前 {doc.versionId} 零污染仍可玩</span>
                      </div>

                      {validation.issues.map((issue, i) => (
                        <div key={i} style={{ fontSize: '11px', lineHeight: 1.45 }}>
                          <span className="chip red mono" style={{ marginRight: '5px' }}>
                            {issue.code}
                          </span>
                          <span className="mono" style={{ color: '#cbd5e1', fontSize: '10.5px' }}>
                            {issue.path}
                          </span>
                          <div style={{ color: '#fecaca', marginTop: '2px' }}>{issue.message}</div>
                          <div style={{ color: '#fde68a', fontSize: '10.5px' }}>
                            建议：{issue.suggestion}
                          </div>
                        </div>
                      ))}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '3px' }}>
                        {validation.issues.some((i) => i.code === 'STALE_BASE_VERSION') && (
                          <button
                            type="button"
                            className="studio-btn warn sm"
                            onClick={() => onRecoverProposal('rebase_latest_draft')}
                          >
                            <RefreshCw size={12} />
                            <span>基于最新草稿 ({doc.versionId}) 重新生成补丁</span>
                          </button>
                        )}
                        {validation.issues.some((i) => i.code === 'DANGLING_ACTION_REF') && (
                          <button
                            type="button"
                            className="studio-btn warn sm"
                            onClick={() => onRecoverProposal('rebind_action')}
                          >
                            <Wrench size={12} />
                            <span>一键修复为已有动作并复检</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="studio-btn sm"
                          onClick={onRejectProposal}
                        >
                          放弃补丁
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Confirm / Reject Action Bar */}
                  <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      className="studio-btn success"
                      style={{ flex: 1 }}
                      disabled={!validation.valid}
                      onClick={onApproveProposal}
                    >
                      <CheckCircle2 size={14} />
                      <span>批准应用并提交新版本</span>
                    </button>
                    <button
                      type="button"
                      className="studio-btn"
                      onClick={onRejectProposal}
                    >
                      拒绝
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Collapsible Immutable Version Timeline & Rollback */}
            <div className="section-card">
              <button
                type="button"
                className="section-title"
                style={{ background: 'none', border: 'none', padding: 0, width: '100%' }}
                onClick={() => setShowHistory((v) => !v)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <History size={13} color="#a78bfa" />
                  <span>不可变版本历史与一键回溯 ({versions.length})</span>
                </span>
                {showHistory ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>

              {showHistory && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {[...versions].reverse().map((v) => {
                    const isCurrent = v.versionId === doc.versionId;
                    return (
                      <div
                        key={v.versionId}
                        className={`entity-card interactive ${isCurrent ? 'selected' : ''}`}
                        style={{ padding: '7px 9px', background: 'rgba(9,12,18,0.52)' }}
                        onClick={() => onSelectVersion(v.versionId)}
                      >
                        <div className="entity-row">
                          <span style={{ fontWeight: 700, fontSize: '11.5px' }}>{v.label}</span>
                          <span className={`chip ${isCurrent ? 'green' : ''}`}>
                            {isCurrent ? '当前试玩中' : '切换试玩'}
                          </span>
                        </div>
                        <div className="entity-sub" style={{ fontSize: '10.5px' }}>
                          {v.summary}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== TAB 2: Turn Context Inspector ==================== */}
        {activeTab === 'context' && (
          <>
            {!activeAudit ? (
              <div className="empty-box" style={{ marginTop: '12px' }}>
                <FileJson size={24} color="#64748b" />
                <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                  尚无对话上下文审计记录
                </div>
                <div style={{ fontSize: '11.5px', lineHeight: 1.55 }}>
                  在中间 390px 手机试玩舱点击一条快捷测试胶囊（例如「🎯 世界书命中测试」或「⚪ 未命中对照」）或发送任意私信，这里会立刻公开当轮注入模型的完整 RuntimeState、世界书 HIT/MISS 判决原因与原始 OpenAI `messages[]` JSON。
                </div>
              </div>
            ) : (
              <>
                {/* Turn Selector */}
                <div className="section-card">
                  <div className="section-title">
                    <span>选择审计轮次</span>
                    <span className="chip purple tabular">共 {audits.length} 轮</span>
                  </div>
                  <select
                    className="form-input"
                    value={activeAudit.turnId}
                    onChange={(e) => onSelectTurnId(e.target.value)}
                  >
                    {[...audits].reverse().map((a, idx) => (
                      <option key={a.turnId} value={a.turnId}>
                        #{audits.length - idx} [{a.boundVersionId}] {a.userInput.slice(0, 26)} (HIT:{a.matchedWorldbookIds.length})
                      </option>
                    ))}
                  </select>

                  {/* Provider Telemetry Pills */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }} className="tabular">
                    <span
                      className={`chip ${
                        activeAudit.providerMode === 'simulator' ? 'amber' : 'green'
                      }`}
                    >
                      {activeAudit.providerMode === 'simulator'
                        ? '本地确定性模拟器'
                        : `真实模型 (${activeAudit.providerMode})`}
                    </span>
                    <span className="chip mono">{activeAudit.modelName}</span>
                    <span className="chip">{activeAudit.latencyMs} ms</span>
                    <span className="chip blue">版本 {activeAudit.boundVersionId}</span>
                  </div>

                  <div
                    style={{
                      padding: '7px 9px',
                      borderRadius: '7px',
                      background: 'rgba(9,12,18,0.6)',
                      border: '1px solid var(--studio-border)',
                      fontSize: '11.5px',
                    }}
                  >
                    <span style={{ color: 'var(--text-muted)' }}>本轮玩家输入：</span>
                    <span style={{ color: '#f8fafc', fontWeight: 600 }}>「{activeAudit.userInput}」</span>
                  </div>
                </div>

                {/* RuntimeState Snapshot injected into prompt */}
                <div className="section-card">
                  <div className="section-title">
                    <span>本轮注入的 RuntimeState 快照</span>
                    <span className="chip">{activeAudit.recentSceneEvents.length} 条场景事件</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }} className="tabular">
                    {Object.entries(activeAudit.runtimeStateSnapshot).map(([k, v]) => (
                      <span
                        key={k}
                        className={`chip mono ${
                          v === true ? 'green' : k === 'affection' ? 'amber' : ''
                        }`}
                      >
                        {k}={String(v)}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Worldbook HIT vs MISS Audit Matrix */}
                <div className="section-card">
                  <div className="section-title">
                    <span>世界书条件命中判决 (HIT / MISS)</span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <span className="chip green tabular">
                        HIT {activeAudit.matchedWorldbookIds.length}
                      </span>
                      <span className="chip tabular">
                        MISS {activeAudit.skippedWorldbookIds.length}
                      </span>
                    </div>
                  </div>

                  {activeAudit.worldbookEvaluations.length === 0 ? (
                    <div className="entity-sub">当前版本没有配置任何世界书条目。</div>
                  ) : (
                    activeAudit.worldbookEvaluations.map((ev) => (
                      <div
                        key={ev.entryId}
                        className={`wb-eval-card ${ev.hit ? 'hit' : 'miss'}`}
                      >
                        <div className="entity-row">
                          <span style={{ fontWeight: 700, fontSize: '11.5px' }}>
                            {ev.hit ? '✅ HIT · ' : '⬜ MISS · '}
                            {ev.title}
                          </span>
                          <span className={`chip ${ev.hit ? 'green' : ''}`}>
                            P{ev.priority}
                          </span>
                        </div>

                        {ev.matchedKeywords.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {ev.matchedKeywords.map((kw) => (
                              <span key={kw} className="chip green">
                                命中词：{kw}
                              </span>
                            ))}
                          </div>
                        )}

                        <div style={{ fontSize: '11px', color: ev.hit ? '#d1fae5' : 'var(--text-secondary)' }}>
                          {ev.reason}
                        </div>

                        {ev.hit && ev.injectedContent && (
                          <div
                            style={{
                              padding: '6px 8px',
                              borderRadius: '6px',
                              background: 'rgba(16, 185, 129, 0.10)',
                              border: '1px solid rgba(16, 185, 129, 0.28)',
                              fontSize: '10.5px',
                              color: '#ecfdf5',
                              lineHeight: 1.5,
                            }}
                          >
                            {ev.injectedContent}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* System Prompt Preview */}
                <div className="section-card">
                  <button
                    type="button"
                    className="section-title"
                    style={{ background: 'none', border: 'none', padding: 0, width: '100%' }}
                    onClick={() => setShowSystemPrompt((v) => !v)}
                  >
                    <span>查看组装后的 System Prompt</span>
                    {showSystemPrompt ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {showSystemPrompt && (
                    <pre className="code-block">{activeAudit.systemPrompt}</pre>
                  )}
                </div>

                {/* Raw OpenAI messages[] JSON Payload */}
                <div className="section-card">
                  <div className="section-title">
                    <button
                      type="button"
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        fontWeight: 700,
                        fontSize: '11.5px',
                      }}
                      onClick={() => setShowRawJson((v) => !v)}
                    >
                      {showRawJson ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      <span>
                        原始 OpenAI messages[] Payload ({activeAudit.openaiMessagesPayload.length} 条)
                      </span>
                    </button>
                    <button
                      type="button"
                      className="studio-btn sm"
                      onClick={handleCopyPayload}
                    >
                      <Copy size={11} />
                      <span>{copied ? '已复制' : '复制 JSON'}</span>
                    </button>
                  </div>
                  {showRawJson && (
                    <pre className="code-block">
                      {JSON.stringify(activeAudit.openaiMessagesPayload, null, 2)}
                    </pre>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
