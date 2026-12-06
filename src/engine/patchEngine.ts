import type {
  PatchOp,
  PatchProposal,
  TargetLocation,
  ValidationResult,
  WorkDocument,
  WorkVersionRecord,
} from '../types/schema';
import { validatePatchProposal } from './validator';

export function cloneDocument(doc: WorkDocument): WorkDocument {
  return structuredClone(doc);
}

/**
 * Inspects a creator instruction against the current WorkDocument and returns
 * deduplicated concrete located JSON paths & entity labels before generating/applying patches.
 */
export function locateTargets(doc: WorkDocument, instruction: string): TargetLocation[] {
  const text = instruction.trim();
  const lower = text.toLowerCase();
  const locations: TargetLocation[] = [];
  const seenPaths = new Set<string>();

  const pushUnique = (loc: TargetLocation) => {
    if (seenPaths.has(loc.path)) return;
    seenPaths.add(loc.path);
    locations.push(loc);
  };

  if (/runtimesession|聊天记录|清空历史|修改会话|玩家状态历史/i.test(text)) {
    pushUnique({
      path: 'runtimeSession.messages',
      entityKind: 'forbidden',
      entityId: 'runtimeSession',
      label: '运行时会话（受保护边界）',
      reason: '检测到试图触碰玩家运行时数据，校验门禁将执行越界拦截。',
    });
    return locations;
  }

  // Detect pure local hotspot relocation / tweak (Round 2) so it doesn't falsely flag dm_chat.headerNav
  const isLocalHotspotEdit =
    /茶几|热区|hotspot|按钮.*移|迁移|改成热区|坐标|局部微调/i.test(text) &&
    !/新增.*客厅|加.*客厅|新建.*页|新增.*场景|阳台|balcony/i.test(text);

  if (/茶几|热区|hotspot|按钮.*移|迁移|改成热区|坐标/i.test(text)) {
    const livingRoom = doc.pages.living_room;
    if (livingRoom) {
      const btn = livingRoom.elements.find(
        (e) => e.kind === 'button' && e.actionId === 'drop_midnight_snack',
      );
      const hs = livingRoom.elements.find(
        (e) => e.kind === 'hotspot' && e.actionId === 'drop_midnight_snack',
      );
      if (btn) {
        pushUnique({
          path: `pages.living_room.elements.${btn.id}`,
          entityKind: 'element',
          entityId: btn.id,
          label: `客厅按钮「${btn.label}」`,
          reason: '待迁移的现有交互元素，保持原 actionId 复用。',
        });
      } else if (hs) {
        pushUnique({
          path: `pages.living_room.elements.${hs.id}`,
          entityKind: 'element',
          entityId: hs.id,
          label: `客厅热区「${hs.label}」`,
          reason: '已定位茶几交互热区，可直接微调坐标或展示文案。',
        });
      }
      if (doc.actions.drop_midnight_snack) {
        pushUnique({
          path: 'actions.drop_midnight_snack',
          entityKind: 'action',
          entityId: 'drop_midnight_snack',
          label: '动作「放下夜宵」(保持复用)',
          reason: '页面与动作解耦，本次局部微调无需修改该动作定义。',
        });
      }
    }
  }

  if (!isLocalHotspotEdit && /客厅|living_room|新场景|新页面|新增.*页|阳台|balcony|厨房|书房|收银台|便利店/i.test(text)) {
    if (doc.pages.dm_chat) {
      pushUnique({
        path: 'pages.dm_chat.headerNav',
        entityKind: 'page',
        entityId: 'dm_chat',
        label: '私信页顶部导航入口',
        reason: '用于挂载进入新场景的跨页入口按钮。',
      });
    }
    const targetSceneId = /阳台|balcony/i.test(text)
      ? 'balcony'
      : /客厅|living_room/i.test(text)
        ? 'living_room'
        : 'custom_scene';
    pushUnique({
      path: `pages.${targetSceneId}`,
      entityKind: 'page',
      entityId: targetSceneId,
      label: doc.pages[targetSceneId]
        ? `已有场景页「${doc.pages[targetSceneId].title}」`
        : `待新增场景页 (${targetSceneId})`,
      reason: '场景页使用 scene_hotspot 布局与背景图渲染。',
    });
    if (/夜宵|drop_midnight_snack/i.test(text)) {
      pushUnique({
        path: 'actions.drop_midnight_snack',
        entityKind: 'action',
        entityId: 'drop_midnight_snack',
        label: '动作「放下夜宵」',
        reason: '承载状态变更 (snackPlaced=true) 与场景事件回流。',
      });
    }
  }

  if (/世界书|worldbook|设定|暗号|偏好|反差|触发条件/i.test(text)) {
    const existingWb = doc.worldbook.find((w) => w.id === 'wb_after_stream_secret');
    pushUnique({
      path: existingWb ? `worldbook.${existingWb.id}` : 'worldbook[]',
      entityKind: 'worldbook',
      entityId: existingWb?.id || 'wb_new_entry',
      label: existingWb ? `世界书「${existingWb.title}」` : '世界书条目集合 (worldbook)',
      reason: '独立条件触发设定表，按当轮关键词与状态评估入模。',
    });
  }

  if (/幽灵猫|phantom|悬空|无效动作|错误动作/i.test(lower)) {
    const targetPage = doc.pages.living_room ? 'living_room' : doc.opening.entryPageId;
    pushUnique({
      path: `pages.${targetPage}.elements.el_hs_phantom_cat`,
      entityKind: 'element',
      entityId: 'el_hs_phantom_cat',
      label: '新增热区（测试悬空 actionId）',
      reason: '将引用不存在的 pet_phantom_cat，验证引用完整性门禁拦截。',
    });
  }

  if (/开场|第一句|开场白/i.test(text)) {
    pushUnique({
      path: 'opening.firstMessage',
      entityKind: 'opening',
      entityId: 'opening',
      label: '作品开场首条消息',
      reason: '控制玩家进入私信页时收到的第一句话。',
    });
  }

  if (/人设|性格|角色|头像|改名/i.test(text)) {
    pushUnique({
      path: 'character',
      entityKind: 'character',
      entityId: doc.character.id,
      label: `角色设定「${doc.character.name}」`,
      reason: '修改角色基础资料与 System Persona。',
    });
  }

  if (locations.length === 0) {
    pushUnique({
      path: 'pages.dm_chat',
      entityKind: 'page',
      entityId: 'dm_chat',
      label: `主页面「${doc.pages.dm_chat?.title || '私信'}」`,
      reason: '默认定位当前作品主入口结构。',
    });
  }

  return locations;
}

export function computeNextVersionId(
  currentVersionId: string,
  existingVersionIds: string[] = [],
  suggestedId?: string,
): string {
  const taken = new Set(existingVersionIds);
  if (suggestedId && !taken.has(suggestedId)) {
    return suggestedId;
  }

  const match = /^v(\d+)\.(\d+)$/.exec(currentVersionId.trim());
  let major = match ? Number(match[1]) : 1;
  let minor = match ? Number(match[2]) : 0;

  let candidate = `v${major}.${minor + 1}`;
  let guard = 0;
  while (taken.has(candidate) && guard < 100) {
    minor += 1;
    candidate = `v${major}.${minor + 1}`;
    guard += 1;
  }
  return candidate;
}

export interface ApplyPatchResult {
  ok: boolean;
  validation: ValidationResult;
  document: WorkDocument;
  versionRecord?: WorkVersionRecord;
}

/**
 * Pure atomic patch commit engine.
 * - Never mutates `currentDoc`.
 * - Runs all 4 validation gates before touching anything.
 * - On failure: returns `{ ok: false, validation, document: currentDoc }`.
 * - On success: returns brand-new immutable `WorkDocument` + `WorkVersionRecord`.
 */
export function applyPatchProposal(
  currentDoc: WorkDocument,
  proposal: PatchProposal,
  options?: {
    existingVersionIds?: string[];
    nextVersionId?: string;
    source?: WorkVersionRecord['source'];
  },
): ApplyPatchResult {
  const validation = validatePatchProposal(currentDoc, proposal);
  if (!validation.valid) {
    return {
      ok: false,
      validation,
      document: currentDoc,
    };
  }

  const nextDoc = cloneDocument(currentDoc);

  for (const op of proposal.ops) {
    switch (op.type) {
      case 'upsert_page':
        nextDoc.pages[op.page.id] = structuredClone(op.page);
        break;
      case 'patch_page_nav': {
        const page = nextDoc.pages[op.pageId];
        if (page) {
          page.headerNav = structuredClone(op.headerNav);
        }
        break;
      }
      case 'upsert_page_element': {
        const page = nextDoc.pages[op.pageId];
        if (page) {
          const idx = page.elements.findIndex((e) => e.id === op.element.id);
          if (idx >= 0) {
            page.elements[idx] = structuredClone(op.element);
          } else {
            page.elements.push(structuredClone(op.element));
          }
        }
        break;
      }
      case 'replace_page_element': {
        const page = nextDoc.pages[op.pageId];
        if (page) {
          const idx = page.elements.findIndex((e) => e.id === op.targetElementId);
          if (idx >= 0) {
            page.elements[idx] = structuredClone(op.element);
          }
        }
        break;
      }
      case 'remove_page_element': {
        const page = nextDoc.pages[op.pageId];
        if (page) {
          page.elements = page.elements.filter((e) => e.id !== op.targetElementId);
        }
        break;
      }
      case 'upsert_action':
        nextDoc.actions[op.action.id] = structuredClone(op.action);
        break;
      case 'upsert_worldbook': {
        const idx = nextDoc.worldbook.findIndex((w) => w.id === op.entry.id);
        if (idx >= 0) {
          nextDoc.worldbook[idx] = structuredClone(op.entry);
        } else {
          nextDoc.worldbook.unshift(structuredClone(op.entry));
        }
        break;
      }
      case 'remove_worldbook':
        nextDoc.worldbook = nextDoc.worldbook.filter((w) => w.id !== op.entryId);
        break;
      case 'update_character':
        nextDoc.character = { ...nextDoc.character, ...structuredClone(op.patch) };
        break;
      case 'update_opening':
        nextDoc.opening = {
          ...nextDoc.opening,
          ...structuredClone(op.patch),
          initialState: {
            ...nextDoc.opening.initialState,
            ...(op.patch.initialState ? structuredClone(op.patch.initialState) : {}),
          },
        };
        break;
      case 'raw_set':
        break;
    }
  }

  const nextVersionId = computeNextVersionId(
    currentDoc.versionId,
    options?.existingVersionIds ?? [currentDoc.versionId],
    options?.nextVersionId,
  );
  nextDoc.versionId = nextVersionId;
  nextDoc.versionLabel = proposal.targetVersionLabel || `${nextVersionId} AI 修订版`;

  const versionRecord: WorkVersionRecord = {
    versionId: nextVersionId,
    label: `${nextVersionId} ${proposal.targetVersionLabel}`,
    summary: proposal.summary,
    createdAt: new Date().toISOString(),
    source: options?.source || 'agent',
    parentVersionId: currentDoc.versionId,
    document: cloneDocument(nextDoc),
  };

  return {
    ok: true,
    validation,
    document: nextDoc,
    versionRecord,
  };
}

export interface PatchOpDiffView {
  opId: string;
  badge: string;
  tone: 'add' | 'modify' | 'remove' | 'danger';
  path: string;
  description: string;
  beforeText?: string;
  afterText?: string;
  reusedActionId?: string;
}

/**
 * Null-safe Diff View builder. Never throws even on malformed ops returned by a real LLM.
 */
export function describePatchOp(op: PatchOp, currentDoc: WorkDocument): PatchOpDiffView {
  if (!op || typeof op !== 'object') {
    return {
      opId: 'malformed',
      badge: 'MALFORMED OP',
      tone: 'danger',
      path: '(unknown)',
      description: '补丁操作结构非法（空值或非对象）',
    };
  }

  const opId = op.opId || 'op_unknown';
  const path = typeof op.path === 'string' && op.path ? op.path : '(未提供路径)';
  const description = typeof op.description === 'string' && op.description ? op.description : '未提供变更说明';

  switch (op.type) {
    case 'upsert_page': {
      if (!op.page || typeof op.page !== 'object' || !op.page.id) {
        return {
          opId,
          badge: 'MALFORMED PAGE',
          tone: 'danger',
          path,
          description: `${description}（缺少 op.page 或 page.id）`,
        };
      }
      const existed = Boolean(currentDoc.pages[op.page.id]);
      const elemCount = Array.isArray(op.page.elements) ? op.page.elements.length : 0;
      return {
        opId,
        badge: existed ? 'UPDATE PAGE' : 'ADD PAGE',
        tone: existed ? 'modify' : 'add',
        path,
        description,
        beforeText: existed
          ? `旧页面：${currentDoc.pages[op.page.id].title} (${currentDoc.pages[op.page.id].elements.length} 元素)`
          : '无此页面',
        afterText: `页面：${op.page.title || op.page.id} · layout=${op.page.layoutType || '?'} · ${elemCount} 个元素`,
      };
    }
    case 'patch_page_nav': {
      const prev = currentDoc.pages[op.pageId]?.headerNav || [];
      const nextList = Array.isArray(op.headerNav) ? op.headerNav : null;
      return {
        opId,
        badge: nextList ? 'PATCH NAV' : 'MALFORMED NAV',
        tone: nextList ? 'modify' : 'danger',
        path,
        description,
        beforeText: prev.length > 0 ? prev.map((n) => `${n.label} -> ${n.targetPageId}`).join('、') : '无顶部跳转入口',
        afterText: nextList
          ? nextList.map((n) => `${n?.label || '?'} -> ${n?.targetPageId || '?'}`).join('、') || '清空入口'
          : 'headerNav 缺少数组结构',
      };
    }
    case 'replace_page_element': {
      if (!op.element || typeof op.element !== 'object') {
        return {
          opId,
          badge: 'MALFORMED ELEMENT',
          tone: 'danger',
          path,
          description: `${description}（缺少 op.element 对象）`,
        };
      }
      const prevEl = currentDoc.pages[op.pageId]?.elements.find((e) => e.id === op.targetElementId);
      const reused =
        (op.element.kind === 'hotspot' || op.element.kind === 'button') &&
        prevEl &&
        (prevEl.kind === 'hotspot' || prevEl.kind === 'button') &&
        prevEl.actionId === op.element.actionId
          ? op.element.actionId
          : undefined;
      return {
        opId,
        badge: 'LOCAL REPLACE',
        tone: 'modify',
        path,
        description,
        beforeText: prevEl
          ? `${prevEl.kind} 「${prevEl.label}」${'actionId' in prevEl ? ` (action: ${prevEl.actionId})` : ''}`
          : `元素 ${op.targetElementId || '?'} (未找到)`,
        afterText:
          op.element.kind === 'hotspot'
            ? `hotspot 「${op.element.label || '?'}」 @ (${op.element.xPct}%, ${op.element.yPct}%, ${op.element.widthPct}×${op.element.heightPct}%) -> action: ${op.element.actionId || '?'}`
            : `${op.element.kind || '?'} 「${op.element.label || '?'}」`,
        reusedActionId: reused,
      };
    }
    case 'upsert_page_element': {
      if (!op.element || typeof op.element !== 'object') {
        return {
          opId,
          badge: 'MALFORMED ELEMENT',
          tone: 'danger',
          path,
          description: `${description}（缺少 op.element 对象）`,
        };
      }
      return {
        opId,
        badge: 'UPSERT ELEMENT',
        tone: 'add',
        path,
        description,
        afterText:
          op.element.kind === 'hotspot'
            ? `hotspot 「${op.element.label || '?'}」 @ (${op.element.xPct}%, ${op.element.yPct}%) -> action: ${op.element.actionId || '?'}`
            : `${op.element.kind || '?'} 「${op.element.label || '?'}」${'actionId' in op.element ? ` -> action: ${op.element.actionId}` : ''}`,
      };
    }
    case 'remove_page_element':
      return {
        opId,
        badge: 'REMOVE ELEMENT',
        tone: 'remove',
        path,
        description,
        beforeText: `元素 ${op.targetElementId || '?'}`,
        afterText: '已移除',
      };
    case 'upsert_action': {
      if (!op.action || typeof op.action !== 'object' || !op.action.id) {
        return {
          opId,
          badge: 'MALFORMED ACTION',
          tone: 'danger',
          path,
          description: `${description}（缺少 op.action 或 action.id）`,
        };
      }
      const existed = Boolean(currentDoc.actions[op.action.id]);
      const muts = Array.isArray(op.action.stateMutations)
        ? op.action.stateMutations.map((m) => `${m.key}:${m.op}(${m.value ?? ''})`).join(', ')
        : '无效 mutations';
      return {
        opId,
        badge: existed ? 'UPDATE ACTION' : 'ADD ACTION',
        tone: existed ? 'modify' : 'add',
        path,
        description,
        afterText: `actionId=${op.action.id} · 变更 ${muts}`,
      };
    }
    case 'upsert_worldbook': {
      if (!op.entry || typeof op.entry !== 'object' || !op.entry.id) {
        return {
          opId,
          badge: 'MALFORMED WORLDBOOK',
          tone: 'danger',
          path,
          description: `${description}（缺少 op.entry 或 entry.id）`,
        };
      }
      const existed = currentDoc.worldbook.some((w) => w.id === op.entry.id);
      const kws = Array.isArray(op.entry.activation?.keywords)
        ? op.entry.activation.keywords.join(', ')
        : '(缺少 keywords)';
      return {
        opId,
        badge: existed ? 'UPDATE WORLDBOOK' : 'ADD WORLDBOOK',
        tone: existed ? 'modify' : 'add',
        path,
        description,
        afterText: `「${op.entry.title || op.entry.id}」 · 关键词 [${kws}] · 优先级 ${op.entry.priority ?? '?'}`,
      };
    }
    case 'remove_worldbook':
      return {
        opId,
        badge: 'REMOVE WORLDBOOK',
        tone: 'remove',
        path,
        description,
        beforeText: op.entryId || '?',
        afterText: '已删除',
      };
    case 'update_character':
      return {
        opId,
        badge: op.patch && typeof op.patch === 'object' ? 'UPDATE CHARACTER' : 'MALFORMED PATCH',
        tone: op.patch && typeof op.patch === 'object' ? 'modify' : 'danger',
        path,
        description,
        afterText: op.patch && typeof op.patch === 'object' ? Object.keys(op.patch).join(', ') : '缺少 patch 对象',
      };
    case 'update_opening':
      return {
        opId,
        badge: op.patch && typeof op.patch === 'object' ? 'UPDATE OPENING' : 'MALFORMED PATCH',
        tone: op.patch && typeof op.patch === 'object' ? 'modify' : 'danger',
        path,
        description,
        afterText:
          op.patch && typeof op.patch === 'object'
            ? op.patch.firstMessage || Object.keys(op.patch).join(', ')
            : '缺少 patch 对象',
      };
    case 'raw_set':
      return {
        opId,
        badge: 'FORBIDDEN WRITE',
        tone: 'danger',
        path,
        description,
        afterText: `尝试直接写入 ${path}`,
      };
    default:
      return {
        opId,
        badge: 'UNKNOWN OP',
        tone: 'danger',
        path,
        description: `未知操作类型：${String((op as { type?: unknown }).type)}`,
      };
  }
}
