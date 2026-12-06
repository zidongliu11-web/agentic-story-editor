import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Layers,
  Link2,
  Plus,
  Save,
  Sparkles,
  User,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  HotspotPageElement,
  PageElement,
  WorkDocument,
  WorldbookActivation,
  WorldbookEntry,
} from '../types/schema';

interface WorkExplorerProps {
  doc: WorkDocument;
  onCommitManualDoc: (nextDoc: WorkDocument, changeSummary: string) => void;
  onSendToAgent: (prefillPrompt: string) => void;
  onNavigatePage: (pageId: string) => void;
}

type ExplorerTab = 'character' | 'pages' | 'actions' | 'worldbook';

export const WorkExplorer: React.FC<WorkExplorerProps> = ({
  doc,
  onCommitManualDoc,
  onSendToAgent,
  onNavigatePage,
}) => {
  const [tab, setTab] = useState<ExplorerTab>('pages');
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [selectedElementKey, setSelectedElementKey] = useState<string | null>(null);
  const [selectedWbId, setSelectedWbId] = useState<string | null>(doc.worldbook[0]?.id ?? null);

  // Character / opening edit buffers
  const [charName, setCharName] = useState(doc.character.name);
  const [charStatus, setCharStatus] = useState(doc.character.statusLine);
  const [charPersona, setCharPersona] = useState(doc.character.systemPersona);
  const [firstMessage, setFirstMessage] = useState(doc.opening.firstMessage);

  // Selected page edit buffers
  const [pageTitle, setPageTitle] = useState('');
  const [pageAmbient, setPageAmbient] = useState('');

  // Selected element edit buffers
  const [elLabel, setElLabel] = useState('');
  const [elX, setElX] = useState(30);
  const [elY, setElY] = useState(68);
  const [elW, setElW] = useState(38);
  const [elH, setElH] = useState(16);

  // Selected worldbook edit buffers
  const [wbTitle, setWbTitle] = useState('');
  const [wbKeywords, setWbKeywords] = useState('');
  const [wbPriority, setWbPriority] = useState(80);
  const [wbMode, setWbMode] = useState<WorldbookActivation['mode']>('keyword_any');
  const [wbStateCond, setWbStateCond] = useState('');
  const [wbEnabled, setWbEnabled] = useState(true);
  const [wbContent, setWbContent] = useState('');

  useEffect(() => {
    setCharName(doc.character.name);
    setCharStatus(doc.character.statusLine);
    setCharPersona(doc.character.systemPersona);
    setFirstMessage(doc.opening.firstMessage);
    setSelectedElementKey(null);
    setSelectedPageId(null);
    // Preserve selectedWbId if it still exists in the updated version (fixes P1 reset bug)
    setSelectedWbId((prev) =>
      prev && doc.worldbook.some((w) => w.id === prev) ? prev : (doc.worldbook[0]?.id ?? null),
    );
  }, [doc.workId, doc.versionId, doc.worldbook]);

  useEffect(() => {
    if (!selectedWbId) return;
    const entry = doc.worldbook.find((w) => w.id === selectedWbId);
    if (!entry) return;
    setWbTitle(entry.title);
    setWbKeywords(entry.activation.keywords.join(', '));
    setWbPriority(entry.priority);
    setWbMode(entry.activation.mode);
    const firstPred = entry.activation.statePredicates?.[0];
    setWbStateCond(firstPred ? `${firstPred.key}=${String(firstPred.value ?? '')}` : '');
    setWbEnabled(entry.enabled);
    setWbContent(entry.content);
  }, [selectedWbId, doc.worldbook]);

  const handleSelectPageMeta = (pageId: string) => {
    const p = doc.pages[pageId];
    if (!p) return;
    setSelectedPageId(pageId);
    setSelectedElementKey(null);
    setPageTitle(p.title);
    setPageAmbient(p.ambientText || '');
  };

  const handleSelectElement = (pageId: string, el: PageElement) => {
    setSelectedPageId(null);
    setSelectedElementKey(`${pageId}::${el.id}`);
    setElLabel(el.label);
    if (el.kind === 'hotspot') {
      setElX(el.xPct);
      setElY(el.yPct);
      setElW(el.widthPct);
      setElH(el.heightPct);
    }
  };

  // Compute reverse reference map: actionId -> referencing page elements
  const actionRefMap: Record<string, Array<{ pageId: string; elLabel: string; kind: string }>> = {};
  for (const page of Object.values(doc.pages)) {
    for (const el of page.elements) {
      if (el.kind === 'button' || el.kind === 'hotspot') {
        if (!actionRefMap[el.actionId]) actionRefMap[el.actionId] = [];
        actionRefMap[el.actionId].push({
          pageId: page.id,
          elLabel: el.label,
          kind: el.kind,
        });
      }
    }
  }

  const handleSaveCharacter = () => {
    const next = structuredClone(doc);
    next.character.name = charName.trim() || doc.character.name;
    next.character.statusLine = charStatus.trim() || doc.character.statusLine;
    next.character.systemPersona = charPersona.trim() || doc.character.systemPersona;
    next.opening.firstMessage = firstMessage.trim() || doc.opening.firstMessage;
    onCommitManualDoc(next, `手动编辑角色「${next.character.name}」与开场白`);
  };

  const handleSavePageMeta = () => {
    if (!selectedPageId || !doc.pages[selectedPageId]) return;
    const next = structuredClone(doc);
    next.pages[selectedPageId].title = pageTitle.trim() || next.pages[selectedPageId].title;
    next.pages[selectedPageId].ambientText = pageAmbient.trim();
    onCommitManualDoc(next, `手动编辑页面「${next.pages[selectedPageId].title}」基础信息`);
  };

  const handleSaveElement = () => {
    if (!selectedElementKey) return;
    const [pageId, elId] = selectedElementKey.split('::');
    const next = structuredClone(doc);
    const page = next.pages[pageId];
    if (!page) return;
    const target = page.elements.find((e) => e.id === elId);
    if (!target) return;
    target.label = elLabel.trim() || target.label;
    if (target.kind === 'hotspot') {
      const hs = target as HotspotPageElement;
      hs.xPct = Number(elX);
      hs.yPct = Number(elY);
      hs.widthPct = Number(elW);
      hs.heightPct = Number(elH);
    }
    onCommitManualDoc(next, `手动微调页面 ${pageId} 元素「${target.label}」`);
  };

  const handleSaveWorldbook = () => {
    if (!selectedWbId) return;
    const next = structuredClone(doc);
    const entry = next.worldbook.find((w) => w.id === selectedWbId);
    if (!entry) return;
    entry.title = wbTitle.trim() || entry.title;
    entry.priority = Math.max(0, Math.min(999, Number(wbPriority) || 50));
    entry.enabled = wbEnabled;
    entry.content = wbContent.trim() || entry.content;
    entry.activation.mode = wbMode;
    entry.activation.keywords = wbKeywords
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const condTrimmed = wbStateCond.trim();
    if (condTrimmed.includes('=')) {
      const [k, rawVal] = condTrimmed.split('=');
      const key = k.trim();
      const valStr = rawVal.trim();
      if (key) {
        const parsedVal =
          valStr === 'true'
            ? true
            : valStr === 'false'
              ? false
              : !Number.isNaN(Number(valStr)) && valStr !== ''
                ? Number(valStr)
                : valStr;
        entry.activation.statePredicates = [{ key, op: 'eq', value: parsedVal }];
      }
    } else {
      entry.activation.statePredicates = undefined;
    }

    onCommitManualDoc(next, `手动更新世界书「${entry.title}」`);
  };

  const handleAddWorldbook = () => {
    const next = structuredClone(doc);
    const id = `wb_manual_${Date.now().toString(36).slice(-4)}`;
    const newEntry: WorldbookEntry = {
      id,
      title: '新增条件世界书条目',
      category: '手动新增',
      enabled: true,
      priority: 80,
      activation: {
        mode: 'keyword_any',
        keywords: ['暗号', '回忆'],
        minKeywordMatches: 1,
        matchTarget: 'latest_user_input',
      },
      content: '在这里填写命中关键词后才会注入本轮模型上下文的隐藏设定或角色秘密。',
    };
    next.worldbook.unshift(newEntry);
    setSelectedWbId(id);
    onCommitManualDoc(next, `手动新增世界书「${newEntry.title}」`);
  };

  return (
    <aside className="explorer-pane" aria-label="作品结构与检查器">
      <div className="pane-header">
        <div className="pane-title">
          <Layers size={14} color="#a78bfa" />
          <span>作品数据资产</span>
        </div>
        <span className="pane-badge tabular">{doc.versionId}</span>
      </div>

      <div className="explorer-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'character'}
          className={`explorer-tab ${tab === 'character' ? 'active' : ''}`}
          onClick={() => setTab('character')}
        >
          <User size={13} />
          <span>角色开场</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'pages'}
          className={`explorer-tab ${tab === 'pages' ? 'active' : ''}`}
          onClick={() => setTab('pages')}
        >
          <Layers size={13} />
          <span>页面 ({Object.keys(doc.pages).length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'actions'}
          className={`explorer-tab ${tab === 'actions' ? 'active' : ''}`}
          onClick={() => setTab('actions')}
        >
          <Zap size={13} />
          <span>动作 ({Object.keys(doc.actions).length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'worldbook'}
          className={`explorer-tab ${tab === 'worldbook' ? 'active' : ''}`}
          onClick={() => setTab('worldbook')}
        >
          <BookOpen size={13} />
          <span>世界书 ({doc.worldbook.length})</span>
        </button>
      </div>

      <div className="explorer-body">
        {/* TAB 1: Character & Opening */}
        {tab === 'character' && (
          <div className="entity-card">
            <div className="entity-row">
              <div className="entity-title">
                <Sparkles size={13} color="#fbbf24" />
                <span>角色人设与开场直改</span>
              </div>
              <span className="chip purple">character / opening</span>
            </div>

            <div className="form-field">
              <label className="form-label">角色名称</label>
              <input
                className="form-input"
                value={charName}
                onChange={(e) => setCharName(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">私信状态副标题</label>
              <input
                className="form-input"
                value={charStatus}
                onChange={(e) => setCharStatus(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">开场首条私信 (opening.firstMessage)</label>
              <textarea
                className="form-textarea"
                value={firstMessage}
                onChange={(e) => setFirstMessage(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">System Persona（核心人设提示词）</label>
              <textarea
                className="form-textarea"
                style={{ minHeight: '96px' }}
                value={charPersona}
                onChange={(e) => setCharPersona(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="studio-btn primary sm"
              onClick={handleSaveCharacter}
            >
              <Save size={12} />
              <span>保存直改并提交新版本</span>
            </button>
          </div>
        )}

        {/* TAB 2: Pages & Interactive Elements */}
        {tab === 'pages' && (
          <>
            {Object.values(doc.pages).map((page) => (
              <div
                key={page.id}
                className={`entity-card ${selectedPageId === page.id ? 'selected' : ''}`}
              >
                <div className="entity-row">
                  <div className="entity-title">
                    <span>{page.title}</span>
                    <span className="chip blue mono">{page.id}</span>
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      type="button"
                      className="studio-btn sm"
                      onClick={() => handleSelectPageMeta(page.id)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="studio-btn sm"
                      onClick={() => onNavigatePage(page.id)}
                    >
                      预览
                    </button>
                  </div>
                </div>

                <div className="entity-sub">
                  布局：<span className="mono">{page.layoutType}</span>
                  {(page.headerNav || []).length > 0 && (
                    <> · 跨页入口：{(page.headerNav || []).map((n) => `「${n.label}→${n.targetPageId}」`).join(' ')}</>
                  )}
                </div>

                {page.elements.length === 0 ? (
                  <div className="entity-sub" style={{ color: 'var(--text-muted)' }}>
                    暂无交互元素
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', marginTop: '2px' }}>
                    {page.elements.map((el) => {
                      const key = `${page.id}::${el.id}`;
                      const selected = selectedElementKey === key;
                      return (
                        <div
                          key={el.id}
                          className={`entity-card interactive ${selected ? 'selected' : ''}`}
                          style={{ padding: '7px 8px', background: 'rgba(9,12,18,0.58)' }}
                          onClick={() => handleSelectElement(page.id, el)}
                        >
                          <div className="entity-row">
                            <span style={{ fontWeight: 600, fontSize: '11.5px' }}>{el.label}</span>
                            <span
                              className={`chip ${
                                el.kind === 'hotspot'
                                  ? 'amber'
                                  : el.kind === 'button'
                                    ? 'purple'
                                    : ''
                              }`}
                            >
                              {el.kind}
                            </span>
                          </div>
                          <div className="entity-sub mono" style={{ fontSize: '10px' }}>
                            {'actionId' in el && <>actionId: {el.actionId}</>}
                            {el.kind === 'hotspot' && (
                              <> · ({el.xPct}%, {el.yPct}%, {el.widthPct}×{el.heightPct}%)</>
                            )}
                            {el.kind === 'prop_indicator' && <>stateKey: {el.stateKey}</>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            {/* Inline direct editor for selected page metadata */}
            {selectedPageId && doc.pages[selectedPageId] && (
              <div className="entity-card selected">
                <div className="entity-row">
                  <span className="entity-title">直改页面 · {selectedPageId}</span>
                </div>
                <div className="form-field">
                  <label className="form-label">页面标题 (title)</label>
                  <input
                    className="form-input"
                    value={pageTitle}
                    onChange={(e) => setPageTitle(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">氛围提示文案 (ambientText)</label>
                  <textarea
                    className="form-textarea"
                    style={{ minHeight: '54px' }}
                    value={pageAmbient}
                    onChange={(e) => setPageAmbient(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="studio-btn primary sm"
                  onClick={handleSavePageMeta}
                >
                  <Save size={12} />
                  <span>保存页面改动为新版本</span>
                </button>
              </div>
            )}

            {/* Inline direct editor for selected page element */}
            {selectedElementKey && (() => {
              const [pageId, elId] = selectedElementKey.split('::');
              const el = doc.pages[pageId]?.elements.find((e) => e.id === elId);
              if (!el) return null;
              return (
                <div className="entity-card selected">
                  <div className="entity-row">
                    <span className="entity-title">直改元素 · {el.id}</span>
                    <button
                      type="button"
                      className="studio-btn sm"
                      onClick={() =>
                        onSendToAgent(
                          el.kind === 'button'
                            ? `把客厅按钮「${el.label}」改成原木茶几热区，保持复用 ${el.actionId}`
                            : `把热区「${el.label}」稍微往上移一点`,
                        )
                      }
                    >
                      <Wand2 size={11} />
                      <span>交给 AI 改</span>
                    </button>
                  </div>

                  <div className="form-field">
                    <label className="form-label">显示文案 (label)</label>
                    <input
                      className="form-input"
                      value={elLabel}
                      onChange={(e) => setElLabel(e.target.value)}
                    />
                  </div>

                  {el.kind === 'hotspot' && (
                    <div className="coord-grid">
                      <div className="form-field">
                        <label className="form-label">x%</label>
                        <input
                          type="number"
                          className="form-input tabular"
                          value={elX}
                          onChange={(e) => setElX(Number(e.target.value))}
                        />
                      </div>
                      <div className="form-field">
                        <label className="form-label">y%</label>
                        <input
                          type="number"
                          className="form-input tabular"
                          value={elY}
                          onChange={(e) => setElY(Number(e.target.value))}
                        />
                      </div>
                      <div className="form-field">
                        <label className="form-label">w%</label>
                        <input
                          type="number"
                          className="form-input tabular"
                          value={elW}
                          onChange={(e) => setElW(Number(e.target.value))}
                        />
                      </div>
                      <div className="form-field">
                        <label className="form-label">h%</label>
                        <input
                          type="number"
                          className="form-input tabular"
                          value={elH}
                          onChange={(e) => setElH(Number(e.target.value))}
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    className="studio-btn primary sm"
                    onClick={handleSaveElement}
                  >
                    <Save size={12} />
                    <span>保存元素改动为新版本</span>
                  </button>
                </div>
              );
            })()}
          </>
        )}

        {/* TAB 3: Actions Library */}
        {tab === 'actions' && (
          <>
            {Object.keys(doc.actions).length === 0 ? (
              <div className="empty-box">
                <Zap size={20} color="#64748b" />
                <div style={{ fontWeight: 600 }}>当前版本尚未定义场景动作</div>
                <div style={{ fontSize: '11px' }}>
                  在 v1.0 纯私信版本中动作库为空。可切换到 v2.0+ 或运行右侧「R1 加客厅按钮」创建解耦动作。
                </div>
                <button
                  type="button"
                  className="studio-btn sm primary"
                  onClick={() =>
                    onSendToAgent('新增合租客厅页面、顶部入口与底部「放下夜宵」动作按钮')
                  }
                >
                  <Wand2 size={12} />
                  <span>让 AI 添加客厅与动作</span>
                </button>
              </div>
            ) : (
              Object.values(doc.actions).map((act) => {
                const refs = actionRefMap[act.id] || [];
                return (
                  <div key={act.id} className="entity-card">
                    <div className="entity-row">
                      <span className="entity-title">{act.label}</span>
                      <span className="chip purple mono">{act.id}</span>
                    </div>
                    <div className="entity-sub">{act.description}</div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {act.stateMutations.map((m, idx) => (
                        <span key={idx} className="chip mono">
                          {m.key} {m.op} {m.value !== undefined ? String(m.value) : ''}
                        </span>
                      ))}
                    </div>

                    <div
                      style={{
                        marginTop: '3px',
                        paddingTop: '6px',
                        borderTop: '1px solid var(--studio-border)',
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '4px',
                        alignItems: 'center',
                      }}
                    >
                      <Link2 size={11} color="#10b981" />
                      {refs.length > 0 ? (
                        refs.map((r, i) => (
                          <span key={i} className="chip green">
                            被 {r.pageId} · {r.kind}「{r.elLabel}」引用
                          </span>
                        ))
                      ) : (
                        <span className="chip">暂未被页面元素绑定</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {/* TAB 4: Worldbook */}
        {tab === 'worldbook' && (
          <>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="studio-btn sm primary"
                style={{ flex: 1 }}
                onClick={handleAddWorldbook}
              >
                <Plus size={12} />
                <span>手动新增条目</span>
              </button>
              <button
                type="button"
                className="studio-btn sm"
                onClick={() =>
                  onSendToAgent(
                    '新增一条条件触发世界书：提到吉他或弹唱时触发苏晚大学社团乐队的隐藏经历',
                  )
                }
              >
                <Wand2 size={12} />
                <span>AI 新增</span>
              </button>
            </div>

            {doc.worldbook.length === 0 ? (
              <div className="empty-box">
                <BookOpen size={20} color="#64748b" />
                <div style={{ fontWeight: 600 }}>尚无世界书条目</div>
                <div style={{ fontSize: '11px' }}>
                  点击上方「手动新增条目」，或通过右侧 AI 助手添加按关键词/状态触发的条件设定。
                </div>
              </div>
            ) : (
              <>
                {doc.worldbook.map((wb) => {
                  const selected = wb.id === selectedWbId;
                  return (
                    <div
                      key={wb.id}
                      className={`entity-card interactive ${selected ? 'selected' : ''}`}
                      onClick={() => setSelectedWbId(wb.id)}
                    >
                      <div className="entity-row">
                        <span className="entity-title">{wb.title}</span>
                        <span className={`chip ${wb.enabled ? 'green' : ''}`}>
                          {wb.enabled ? `P${wb.priority} · ${wb.activation.mode}` : '已禁用'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {wb.activation.keywords.map((kw) => (
                          <span key={kw} className="chip amber">
                            {kw}
                          </span>
                        ))}
                      </div>
                      <div className="entity-sub" style={{ fontSize: '11px' }}>
                        {wb.content.slice(0, 74)}
                        {wb.content.length > 74 ? '…' : ''}
                      </div>
                    </div>
                  );
                })}

                {selectedWbId && doc.worldbook.some((w) => w.id === selectedWbId) && (
                  <div className="entity-card selected">
                    <div className="entity-row">
                      <span className="entity-title">编辑世界书 · {selectedWbId}</span>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11px' }}>
                        <input
                          type="checkbox"
                          checked={wbEnabled}
                          onChange={(e) => setWbEnabled(e.target.checked)}
                        />
                        <span>启用</span>
                      </label>
                    </div>

                    <div className="form-field">
                      <label className="form-label">标题</label>
                      <input
                        className="form-input"
                        value={wbTitle}
                        onChange={(e) => setWbTitle(e.target.value)}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 84px', gap: '6px' }}>
                      <div className="form-field">
                        <label className="form-label">触发模式 (activation.mode)</label>
                        <select
                          className="form-input"
                          value={wbMode}
                          onChange={(e) =>
                            setWbMode(e.target.value as WorldbookActivation['mode'])
                          }
                        >
                          <option value="keyword_any">keyword_any（关键词）</option>
                          <option value="keyword_and_state">keyword_and_state（词+状态）</option>
                          <option value="always">always（常驻）</option>
                        </select>
                      </div>
                      <div className="form-field">
                        <label className="form-label">优先级 P</label>
                        <input
                          type="number"
                          className="form-input tabular"
                          min={0}
                          max={999}
                          value={wbPriority}
                          onChange={(e) => setWbPriority(Number(e.target.value))}
                        />
                      </div>
                    </div>

                    <div className="form-field">
                      <label className="form-label">触发关键词（逗号分隔）</label>
                      <input
                        className="form-input"
                        value={wbKeywords}
                        onChange={(e) => setWbKeywords(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label className="form-label">状态条件（可选，如 snackPlaced=true）</label>
                      <input
                        className="form-input mono"
                        placeholder="留空则不限制运行态，例：snackPlaced=true"
                        value={wbStateCond}
                        onChange={(e) => setWbStateCond(e.target.value)}
                      />
                    </div>

                    <div className="form-field">
                      <label className="form-label">注入内容 (content)</label>
                      <textarea
                        className="form-textarea"
                        style={{ minHeight: '86px' }}
                        value={wbContent}
                        onChange={(e) => setWbContent(e.target.value)}
                      />
                    </div>

                    <button
                      type="button"
                      className="studio-btn primary sm"
                      onClick={handleSaveWorldbook}
                    >
                      <Save size={12} />
                      <span>保存世界书并提交新版本</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
