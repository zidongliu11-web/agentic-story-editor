import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CopilotRail } from './components/CopilotRail';
import { MobileViewport } from './components/MobileViewport';
import { ModelSettingsModal } from './components/ModelSettingsModal';
import { NewWorkModal } from './components/NewWorkModal';
import { TopBar } from './components/TopBar';
import { WorkExplorer } from './components/WorkExplorer';
import { createBlankWork, createSeedProject } from './data/seedWork';
import {
  type AgentPresetDef,
  RealLlmPlannerError,
  generatePatchProposal,
  recoverPatchProposal,
} from './engine/agentOrchestrator';
import {
  checkServerHealth,
  executeChatTurnWithLlm,
  loadSavedLlmConfig,
  resolveEffectiveProviderMode,
  saveLlmConfig,
} from './engine/llmClient';
import {
  applyPatchProposal,
  cloneDocument,
  computeNextVersionId,
} from './engine/patchEngine';
import {
  buildTurnContext,
  commitChatTurn,
  createRuntimeSession,
  executeSceneAction,
  navigateToPage,
} from './engine/runtimeEngine';
import { validatePatchProposal, validateWorkDocument } from './engine/validator';
import type {
  LlmConfig,
  PatchProposal,
  ProposalRecoveryStrategy,
  RuntimeSession,
  ServerHealthInfo,
  ValidationResult,
  WorkDocument,
  WorkProject,
  WorkVersionRecord,
} from './types/schema';

const PROJECTS_STORAGE_KEY = 'peachcraft_projects_v1';

function sessionKey(projectId: string, versionId: string): string {
  return `${projectId}::${versionId}`;
}

function loadPersistedProjects(): WorkProject[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [createSeedProject()];
    }
    const raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) return [createSeedProject()];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createSeedProject()];
    }
    const validProjects: WorkProject[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.projectId === 'string' &&
        Array.isArray(item.versions) &&
        item.versions.length > 0 &&
        validateWorkDocument(item.activeDraft).length === 0
      ) {
        validProjects.push(item as WorkProject);
      }
    }
    return validProjects.length > 0 ? validProjects : [createSeedProject()];
  } catch {
    return [createSeedProject()];
  }
}

export const App: React.FC = () => {
  const initialProjects = useMemo(() => loadPersistedProjects(), []);
  const [projects, setProjects] = useState<WorkProject[]>(initialProjects);
  const [activeProjectId, setActiveProjectId] = useState<string>(initialProjects[0].projectId);

  const [sessions, setSessions] = useState<Record<string, RuntimeSession>>(() => ({
    [sessionKey(initialProjects[0].projectId, initialProjects[0].activeDraft.versionId)]:
      createRuntimeSession(initialProjects[0].activeDraft),
  }));

  // Right Copilot Rail state
  const [copilotTab, setCopilotTab] = useState<'agent' | 'context'>('agent');
  const [instruction, setInstruction] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [plannerError, setPlannerError] = useState<{
    code: string;
    message: string;
    rawPreview?: string;
  } | null>(null);
  const [proposal, setProposal] = useState<PatchProposal | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string | null>(null);

  // Mobile Runtime UI feedback state
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [lastChatError, setLastChatError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [phoneToast, setPhoneToast] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<{
    tone: 'pass' | 'warn' | 'error';
    text: string;
  } | null>(null);

  // Modals & LLM Config
  const [showModelModal, setShowModelModal] = useState(false);
  const [showNewWorkModal, setShowNewWorkModal] = useState(false);
  const [llmConfig, setLlmConfig] = useState<LlmConfig>(() => loadSavedLlmConfig());
  const [serverHealth, setServerHealth] = useState<ServerHealthInfo>({
    reachable: false,
    hasServerKey: false,
    defaultModel: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
  });

  const phoneToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const studioNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Persist projects cleanly to localStorage so newly created works & edits survive reloads
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
      }
    } catch {
      // Ignore quota exceeded
    }
  }, [projects]);

  useEffect(() => {
    let active = true;
    checkServerHealth().then((info) => {
      if (active) setServerHealth(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const flashStudioNotice = useCallback((tone: 'pass' | 'warn' | 'error', text: string) => {
    setStudioNotice({ tone, text });
    if (studioNoticeTimer.current) clearTimeout(studioNoticeTimer.current);
    studioNoticeTimer.current = setTimeout(() => setStudioNotice(null), 4200);
  }, []);

  const flashPhoneToast = useCallback((text: string) => {
    setPhoneToast(text);
    if (phoneToastTimer.current) clearTimeout(phoneToastTimer.current);
    phoneToastTimer.current = setTimeout(() => setPhoneToast(null), 4600);
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.projectId === activeProjectId) || projects[0],
    [projects, activeProjectId],
  );

  const activeDoc = activeProject.activeDraft;
  const activeSessionKey = sessionKey(activeProject.projectId, activeDoc.versionId);

  const activeSession = useMemo(() => {
    return sessions[activeSessionKey] || createRuntimeSession(activeDoc);
  }, [sessions, activeSessionKey, activeDoc]);

  const validation: ValidationResult | null = useMemo(() => {
    if (!proposal) return null;
    return validatePatchProposal(activeDoc, proposal);
  }, [proposal, activeDoc]);

  const effectiveProvider = useMemo(
    () => resolveEffectiveProviderMode(llmConfig, serverHealth),
    [llmConfig, serverHealth],
  );

  const updateCurrentSession = useCallback(
    (updater: (prev: RuntimeSession) => RuntimeSession) => {
      setSessions((prev) => {
        const current = prev[activeSessionKey] || createRuntimeSession(activeDoc);
        return {
          ...prev,
          [activeSessionKey]: updater(current),
        };
      });
    },
    [activeSessionKey, activeDoc],
  );

  /* ==================== Version & Work Switching ==================== */

  const handleSelectProject = (projectId: string) => {
    const target = projects.find((p) => p.projectId === projectId);
    if (!target) return;
    setActiveProjectId(projectId);
    setProposal(null);
    setPlannerError(null);
    setLastChatError(null);
    setPhoneToast(null);
    const key = sessionKey(target.projectId, target.activeDraft.versionId);
    setSessions((prev) =>
      prev[key] ? prev : { ...prev, [key]: createRuntimeSession(target.activeDraft) },
    );
  };

  const handleSelectVersion = (versionId: string) => {
    const record = activeProject.versions.find((v) => v.versionId === versionId);
    if (!record) return;

    const cloned = cloneDocument(record.document);
    setProjects((prev) =>
      prev.map((p) =>
        p.projectId === activeProject.projectId ? { ...p, activeDraft: cloned } : p,
      ),
    );
    const key = sessionKey(activeProject.projectId, versionId);
    setSessions((prev) =>
      prev[key] ? prev : { ...prev, [key]: createRuntimeSession(cloned) },
    );
    setLastChatError(null);
    setPhoneToast(null);
    flashStudioNotice('pass', `已切换至版本 ${record.label}（可随时试玩或继续二次编辑）`);
  };

  const handleCreateNewWork = (title: string, characterName: string) => {
    const fresh = createBlankWork(title, characterName);
    setProjects((prev) => [...prev, fresh]);
    setActiveProjectId(fresh.projectId);
    setSessions((prev) => ({
      ...prev,
      [sessionKey(fresh.projectId, fresh.activeDraft.versionId)]: createRuntimeSession(
        fresh.activeDraft,
      ),
    }));
    setProposal(null);
    setPlannerError(null);
    setSelectedTurnId(null);
    setLastChatError(null);
    flashStudioNotice('pass', `已新建空白互动作品 ${fresh.title} (v1.0)`);
  };

  const handleResetDefaults = () => {
    try {
      window.localStorage.removeItem(PROJECTS_STORAGE_KEY);
    } catch {
      // ignore
    }
    const seed = createSeedProject();
    setProjects([seed]);
    setActiveProjectId(seed.projectId);
    setSessions({
      [sessionKey(seed.projectId, seed.activeDraft.versionId)]: createRuntimeSession(
        seed.activeDraft,
      ),
    });
    setProposal(null);
    setPlannerError(null);
    setSelectedTurnId(null);
    setLastChatError(null);
    setPhoneToast(null);
    flashStudioNotice('pass', '已恢复默认示范作品《我的合租室友是主播》与全部预置版本');
  };

  /* ==================== Direct Manual Editing from WorkExplorer ==================== */

  const handleCommitManualDoc = (nextDraftRaw: WorkDocument, changeSummary: string) => {
    const issues = validateWorkDocument(nextDraftRaw);
    if (issues.length > 0) {
      flashStudioNotice('error', `直改校验未通过：${issues[0].code} — ${issues[0].message}`);
      return;
    }

    const existingIds = activeProject.versions.map((v) => v.versionId);
    const nextVersionId = computeNextVersionId(activeDoc.versionId, existingIds);
    const committedDoc = cloneDocument(nextDraftRaw);
    committedDoc.versionId = nextVersionId;
    committedDoc.versionLabel = '手动直改版';

    const record: WorkVersionRecord = {
      versionId: nextVersionId,
      label: `${nextVersionId} 手动修订`,
      summary: changeSummary,
      createdAt: new Date().toISOString(),
      source: 'manual',
      parentVersionId: activeDoc.versionId,
      document: cloneDocument(committedDoc),
    };

    setProjects((prev) =>
      prev.map((p) =>
        p.projectId === activeProject.projectId
          ? { ...p, activeDraft: committedDoc, versions: [...p.versions, record] }
          : p,
      ),
    );

    setSessions((prev) => ({
      ...prev,
      [sessionKey(activeProject.projectId, nextVersionId)]: createRuntimeSession(committedDoc),
    }));

    flashStudioNotice(
      'pass',
      `已提交手动修改 ${nextVersionId}：${changeSummary}（旧版本 ${activeDoc.versionId} 保持不变）`,
    );
  };

  /* ==================== Agentic Edit Pipeline ==================== */

  const handleRunPreset = async (preset: AgentPresetDef) => {
    setCopilotTab('agent');
    setInstruction(preset.instruction);
    setPlannerError(null);
    setIsPlanning(true);
    try {
      await new Promise((r) => setTimeout(r, 160));
      const prop = await generatePatchProposal(activeDoc, preset.instruction, {
        presetId: preset.id,
        llmConfig,
        serverHealth,
      });
      setProposal(prop);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '补丁生成失败';
      setPlannerError({ code: 'PLANNER_ERROR', message: msg });
    } finally {
      setIsPlanning(false);
    }
  };

  const runCustomInstruction = async (forceBuiltInPlanner = false) => {
    const cleaned = instruction.trim();
    if (!cleaned) return;
    setCopilotTab('agent');
    setPlannerError(null);
    setIsPlanning(true);
    try {
      await new Promise((r) => setTimeout(r, 160));
      const prop = await generatePatchProposal(activeDoc, cleaned, {
        llmConfig,
        serverHealth,
        forceBuiltInPlanner,
      });
      setProposal(prop);
    } catch (err) {
      if (err instanceof RealLlmPlannerError) {
        setPlannerError({
          code: err.code,
          message: err.message,
          rawPreview: err.rawPreview,
        });
      } else {
        setPlannerError({
          code: 'PLANNER_ERROR',
          message: err instanceof Error ? err.message : '补丁生成异常',
        });
      }
    } finally {
      setIsPlanning(false);
    }
  };

  const handleApproveProposal = () => {
    if (!proposal) return;
    const existingIds = activeProject.versions.map((v) => v.versionId);
    const result = applyPatchProposal(activeDoc, proposal, {
      existingVersionIds: existingIds,
      source: 'agent',
    });

    if (!result.ok || !result.versionRecord) {
      flashStudioNotice('error', '校验门禁未通过，已阻止写入以保护当前可玩版本。');
      return;
    }

    const nextDoc = result.document;
    const record = result.versionRecord;

    setProjects((prev) =>
      prev.map((p) =>
        p.projectId === activeProject.projectId
          ? {
              ...p,
              activeDraft: nextDoc,
              versions: [...p.versions, record],
            }
          : p,
      ),
    );

    setSessions((prev) => ({
      ...prev,
      [sessionKey(activeProject.projectId, nextDoc.versionId)]: createRuntimeSession(nextDoc),
    }));

    setProposal(null);
    setPlannerError(null);
    flashStudioNotice(
      'pass',
      `已原子提交新版本 ${record.label}！原版本 ${activeDoc.versionId} 完整保留可随时切换。`,
    );
  };

  const handleRecoverProposal = (strategy: ProposalRecoveryStrategy) => {
    if (!proposal) return;
    const repaired = recoverPatchProposal(activeDoc, proposal, strategy);
    setProposal(repaired);
    flashStudioNotice('pass', '已生成修复后的结构化补丁，请核对四级校验结果后点击批准应用。');
  };

  /* ==================== Player Runtime Interactions ==================== */

  const handleNavigate = (targetPageId: string) => {
    updateCurrentSession((prev) => navigateToPage(activeDoc, prev, targetPageId));
  };

  const handleTriggerAction = (actionId: string) => {
    const result = executeSceneAction(activeDoc, activeSession, actionId);
    if (!result.ok) {
      flashPhoneToast(result.toastText);
      return;
    }
    setSessions((prev) => ({
      ...prev,
      [activeSessionKey]: result.session,
    }));
    flashPhoneToast(result.toastText);
  };

  const handleResetSession = () => {
    const fresh = createRuntimeSession(activeDoc);
    setSessions((prev) => ({
      ...prev,
      [activeSessionKey]: fresh,
    }));
    setSelectedTurnId(null);
    setLastChatError(null);
    setPhoneToast(null);
    flashStudioNotice('pass', `已重置 ${activeDoc.versionId} 试玩会话至开场状态`);
  };

  const handleSendMessage = async (text: string, overrideConfig?: LlmConfig) => {
    const cleaned = text.trim();
    if (!cleaned || isSendingChat) return;

    const usedConfig = overrideConfig || llmConfig;
    const capturedKey = activeSessionKey;
    const capturedDoc = activeDoc;
    const capturedSession = activeSession;
    const capturedSessionId = capturedSession.sessionId;

    setIsSendingChat(true);
    setLastChatError(null);
    setLastFailedInput(null);

    const effective = resolveEffectiveProviderMode(usedConfig, serverHealth);
    const baseAudit = buildTurnContext(capturedDoc, capturedSession, cleaned, {
      providerMode: effective.mode,
      modelName: effective.modelName,
      latencyMs: 0,
    });

    const callResult = await executeChatTurnWithLlm(
      capturedDoc,
      baseAudit,
      usedConfig,
      serverHealth,
    );

    setIsSendingChat(false);

    if (!callResult.ok) {
      setLastChatError(`${callResult.code}: ${callResult.error}`);
      setLastFailedInput(cleaned);
      return;
    }

    const enrichedAudit = {
      ...baseAudit,
      providerMode: callResult.providerMode,
      modelName: callResult.modelName,
      latencyMs: callResult.latencyMs,
    };

    // P1-2 Stale-Session Race Guard: functionally merge onto latest session state ONLY if sessionId still matches
    setSessions((prev) => {
      const latest = prev[capturedKey] || capturedSession;
      if (latest.sessionId !== capturedSessionId) {
        // User reset the session while the async LLM request was in flight — discard stale reply!
        return prev;
      }
      return {
        ...prev,
        [capturedKey]: commitChatTurn(latest, cleaned, enrichedAudit, callResult.content),
      };
    });
    setSelectedTurnId(enrichedAudit.turnId);
  };

  const handleRetryLast = () => {
    if (lastFailedInput) {
      handleSendMessage(lastFailedInput);
    }
  };

  const handleSwitchSimulatorAndRetry = () => {
    const nextCfg: LlmConfig = { ...llmConfig, mode: 'simulator' };
    setLlmConfig(nextCfg);
    saveLlmConfig(nextCfg);
    setLastChatError(null);
    if (lastFailedInput) {
      handleSendMessage(lastFailedInput, nextCfg);
    }
  };

  const handleInspectTurn = (turnId: string) => {
    setSelectedTurnId(turnId);
    setCopilotTab('context');
  };

  /* ==================== JSON Export / Import ==================== */

  const handleExportJson = () => {
    const payload = JSON.stringify(activeDoc, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc.workId}_${activeDoc.versionId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashStudioNotice('pass', `已导出作品 JSON：${activeDoc.workId}_${activeDoc.versionId}.json`);
  };

  const handleImportJson = (rawText: string) => {
    try {
      const parsed = JSON.parse(rawText) as WorkDocument;
      const issues = validateWorkDocument(parsed);
      if (issues.length > 0) {
        flashStudioNotice(
          'error',
          `导入 JSON 未通过 Schema 校验 (${issues[0].code}): ${issues[0].message}`,
        );
        return;
      }

      const importedId = `proj_import_${Date.now().toString(36)}`;
      const normalizedDoc: WorkDocument = {
        ...parsed,
        workId: parsed.workId || importedId,
        versionId: parsed.versionId || 'v1.0',
      };
      const importedProject: WorkProject = {
        projectId: importedId,
        title: normalizedDoc.title,
        activeDraft: cloneDocument(normalizedDoc),
        versions: [
          {
            versionId: normalizedDoc.versionId,
            label: `${normalizedDoc.versionId} 导入版本`,
            summary: '从本地 JSON 导入并通过完整 Schema 与引用校验。',
            createdAt: new Date().toISOString(),
            source: 'import',
            document: cloneDocument(normalizedDoc),
          },
        ],
      };

      setProjects((prev) => [...prev, importedProject]);
      setActiveProjectId(importedId);
      setSessions((prev) => ({
        ...prev,
        [sessionKey(importedId, normalizedDoc.versionId)]: createRuntimeSession(normalizedDoc),
      }));
      setProposal(null);
      setPlannerError(null);
      flashStudioNotice('pass', `成功导入作品 ${normalizedDoc.title} (${normalizedDoc.versionId})`);
    } catch {
      flashStudioNotice('error', '导入失败：文件内容不是合法的 JSON 格式。');
    }
  };

  return (
    <div className="studio-shell">
      <TopBar
        projects={projects}
        activeProjectId={activeProject.projectId}
        activeVersionId={activeDoc.versionId}
        providerMode={effectiveProvider.mode}
        modelName={effectiveProvider.modelName}
        onSelectProject={handleSelectProject}
        onOpenNewWork={() => setShowNewWorkModal(true)}
        onSelectVersion={handleSelectVersion}
        onOpenModelSettings={() => setShowModelModal(true)}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onResetDefaults={handleResetDefaults}
      />

      {studioNotice && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 80,
            padding: '8px 14px',
            borderRadius: '999px',
            background:
              studioNotice.tone === 'error'
                ? 'rgba(127, 29, 29, 0.95)'
                : studioNotice.tone === 'warn'
                  ? 'rgba(120, 53, 15, 0.95)'
                  : 'rgba(6, 78, 59, 0.95)',
            border: `1px solid ${
              studioNotice.tone === 'error'
                ? 'rgba(239, 68, 68, 0.55)'
                : studioNotice.tone === 'warn'
                  ? 'rgba(245, 158, 11, 0.55)'
                  : 'rgba(16, 185, 129, 0.55)'
            }`,
            color: '#f8fafc',
            fontSize: '12px',
            fontWeight: 600,
            boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
          }}
        >
          {studioNotice.text}
        </div>
      )}

      <div className="studio-workspace">
        <WorkExplorer
          doc={activeDoc}
          onCommitManualDoc={handleCommitManualDoc}
          onSendToAgent={(prefill) => {
            setInstruction(prefill);
            setCopilotTab('agent');
          }}
          onNavigatePage={handleNavigate}
        />

        <MobileViewport
          doc={activeDoc}
          session={activeSession}
          isSending={isSendingChat}
          lastError={lastChatError}
          toastText={phoneToast}
          onSendMessage={(text) => handleSendMessage(text)}
          onNavigate={handleNavigate}
          onTriggerAction={handleTriggerAction}
          onResetSession={handleResetSession}
          onInspectTurn={handleInspectTurn}
          onRetryLast={handleRetryLast}
          onSwitchSimulator={handleSwitchSimulatorAndRetry}
          onDismissToast={() => setPhoneToast(null)}
        />

        <CopilotRail
          activeTab={copilotTab}
          onChangeTab={setCopilotTab}
          doc={activeDoc}
          versions={activeProject.versions}
          instruction={instruction}
          onChangeInstruction={setInstruction}
          isPlanning={isPlanning}
          plannerError={plannerError}
          proposal={proposal}
          validation={validation}
          onRunPreset={handleRunPreset}
          onRunCustomInstruction={() => runCustomInstruction(false)}
          onRetryRealLlmPlanner={() => runCustomInstruction(false)}
          onFallbackBuiltInPlanner={() => runCustomInstruction(true)}
          onDismissPlannerError={() => setPlannerError(null)}
          onApproveProposal={handleApproveProposal}
          onRejectProposal={() => {
            setProposal(null);
            setPlannerError(null);
            flashStudioNotice('warn', '已放弃本次补丁提案，当前版本未做任何改动。');
          }}
          onRecoverProposal={handleRecoverProposal}
          onSelectVersion={handleSelectVersion}
          audits={activeSession.audits}
          selectedTurnId={selectedTurnId}
          onSelectTurnId={setSelectedTurnId}
        />
      </div>

      {showModelModal && (
        <ModelSettingsModal
          config={llmConfig}
          serverHealth={serverHealth}
          onSave={(next) => {
            setLlmConfig(next);
            saveLlmConfig(next);
            flashStudioNotice('pass', '模型连接配置已更新并保存');
          }}
          onClose={() => setShowModelModal(false)}
        />
      )}

      {showNewWorkModal && (
        <NewWorkModal
          onCreate={handleCreateNewWork}
          onClose={() => setShowNewWorkModal(false)}
        />
      )}
    </div>
  );
};

export default App;
