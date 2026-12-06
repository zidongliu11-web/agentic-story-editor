import {
  ALLOWED_PATCH_ROOTS,
  type AllowedPatchRoot,
  type PageElement,
  type PageNode,
  type PatchOp,
  type PatchProposal,
  type RuntimeState,
  type StatePredicate,
  type ValidationGateStatus,
  type ValidationIssue,
  type ValidationResult,
  type WorkDocument,
} from '../types/schema';

const VALID_ELEMENT_KINDS = new Set(['button', 'hotspot', 'header_entry', 'prop_indicator']);
const VALID_LAYOUT_TYPES = new Set(['dm_chat', 'scene_hotspot']);
const VALID_PREDICATE_OPS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'exists']);
const VALID_MUTATION_OPS = new Set(['set', 'inc', 'toggle']);
const VALID_WB_MODES = new Set(['keyword_any', 'keyword_and_state', 'always']);
const VALID_PATCH_OP_TYPES = new Set([
  'upsert_page',
  'patch_page_nav',
  'upsert_page_element',
  'replace_page_element',
  'remove_page_element',
  'upsert_action',
  'upsert_worldbook',
  'remove_worldbook',
  'update_character',
  'update_opening',
  'raw_set',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function evaluatePredicate(predicate: StatePredicate, state: RuntimeState): boolean {
  if (!isPlainObject(predicate) || !isNonEmptyString(predicate.key)) {
    return false;
  }
  const actual = state[predicate.key];
  switch (predicate.op) {
    case 'exists':
      return actual !== undefined;
    case 'eq':
      return actual === predicate.value;
    case 'neq':
      return actual !== predicate.value;
    case 'gt':
      return typeof actual === 'number' && typeof predicate.value === 'number' && actual > predicate.value;
    case 'gte':
      return typeof actual === 'number' && typeof predicate.value === 'number' && actual >= predicate.value;
    case 'lt':
      return typeof actual === 'number' && typeof predicate.value === 'number' && actual < predicate.value;
    case 'lte':
      return typeof actual === 'number' && typeof predicate.value === 'number' && actual <= predicate.value;
    default:
      return false;
  }
}

export function evaluatePredicates(
  predicates: StatePredicate[] | undefined,
  state: RuntimeState,
): boolean {
  if (!Array.isArray(predicates) || predicates.length === 0) return true;
  return predicates.every((p) => evaluatePredicate(p, state));
}

export function isAllowedPatchRoot(root: string): root is AllowedPatchRoot {
  return (ALLOWED_PATCH_ROOTS as readonly string[]).includes(root);
}

function validatePredicateShape(
  pred: unknown,
  path: string,
  issues: ValidationIssue[],
  opId?: string,
) {
  if (!isPlainObject(pred) || !isNonEmptyString(pred.key) || !VALID_PREDICATE_OPS.has(String(pred.op))) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path,
      opId,
      message: `状态条件表达式结构非法（需要非空 key 且 op 为 eq/neq/gt/gte/lt/lte/exists）。`,
      suggestion: '示例：{ "key": "snackPlaced", "op": "eq", "value": true }。',
    });
  }
}

function validateHotspotCoords(
  el: Extract<PageElement, { kind: 'hotspot' }>,
  basePath: string,
  issues: ValidationIssue[],
  opId?: string,
) {
  const nums = [el.xPct, el.yPct, el.widthPct, el.heightPct];
  if (nums.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    issues.push({
      code: 'INVALID_COORDS',
      gate: 'schema_and_coords',
      path: basePath,
      opId,
      message: `热区「${el.label || el.id}」的坐标包含非法非数字值。`,
      suggestion: '请确保 xPct、yPct、widthPct、heightPct 均为 0~100 之间的合法数字。',
    });
    return;
  }
  if (
    el.xPct < 0 ||
    el.xPct > 100 ||
    el.yPct < 0 ||
    el.yPct > 100 ||
    el.widthPct <= 0 ||
    el.heightPct <= 0 ||
    el.xPct + el.widthPct > 100 ||
    el.yPct + el.heightPct > 100
  ) {
    issues.push({
      code: 'INVALID_COORDS',
      gate: 'schema_and_coords',
      path: basePath,
      opId,
      message: `热区「${el.label || el.id}」坐标越界 (x=${el.xPct}, y=${el.yPct}, w=${el.widthPct}, h=${el.heightPct})，超出 0~100% 画面范围。`,
      suggestion: '请调整热区百分比坐标，使 0 <= xPct, yPct <= 100 且 xPct+widthPct <= 100、yPct+heightPct <= 100。',
    });
  }
}

function validatePageElementSchema(
  elRaw: unknown,
  pageId: string,
  issues: ValidationIssue[],
  opId?: string,
) {
  if (!isPlainObject(elRaw)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: `pages.${pageId}.elements`,
      opId,
      message: '页面元素必须是合法对象。',
      suggestion: '检查 elements 数组中是否存在空值或非对象项。',
    });
    return;
  }

  const el = elRaw as unknown as PageElement & Record<string, unknown>;
  const idLabel = isNonEmptyString(el.id) ? el.id : 'unknown';
  const basePath = `pages.${pageId}.elements.${idLabel}`;

  if (!isNonEmptyString(el.id)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: `pages.${pageId}.elements`,
      opId,
      message: '页面元素缺少非空 id。',
      suggestion: '为该元素指定唯一 id，例如 el_hs_table_snack。',
    });
  }
  if (!isNonEmptyString(el.label)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: `${basePath}.label`,
      opId,
      message: `元素 ${idLabel} 缺少显示文案 label。`,
      suggestion: '填写可读的按钮或热区名称。',
    });
  }
  if (!VALID_ELEMENT_KINDS.has(String(el.kind))) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: `${basePath}.kind`,
      opId,
      message: `元素 ${idLabel} 的类型 kind="${String(el.kind)}" 不合法，仅支持 button | hotspot | header_entry | prop_indicator。`,
      suggestion: '请将 kind 改为合法枚举值（例如 button 或 hotspot）。',
    });
    return;
  }

  if (el.kind === 'button') {
    if (!isNonEmptyString(el.actionId)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `${basePath}.actionId`,
        opId,
        message: `按钮元素「${el.label || idLabel}」缺少非空 actionId。`,
        suggestion: '绑定一个已定义的 actionId。',
      });
    }
  } else if (el.kind === 'hotspot') {
    if (!isNonEmptyString(el.actionId)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `${basePath}.actionId`,
        opId,
        message: `热区元素「${el.label || idLabel}」缺少非空 actionId。`,
        suggestion: '绑定一个已定义的 actionId。',
      });
    }
    validateHotspotCoords(el, basePath, issues, opId);
    if (el.visualPropWhen !== undefined) {
      if (!isPlainObject(el.visualPropWhen) || !isPlainObject(el.visualPropWhen.predicate)) {
        issues.push({
          code: 'SCHEMA_INVALID',
          gate: 'schema_and_coords',
          path: `${basePath}.visualPropWhen`,
          opId,
          message: `热区「${el.label || idLabel}」的 visualPropWhen 缺少合法 predicate。`,
          suggestion: '为 visualPropWhen 提供 predicate、propType 与 caption，或省略该字段。',
        });
      } else {
        validatePredicateShape(
          el.visualPropWhen.predicate,
          `${basePath}.visualPropWhen.predicate`,
          issues,
          opId,
        );
      }
    }
  } else if (el.kind === 'header_entry') {
    if (!isNonEmptyString(el.targetPageId)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `${basePath}.targetPageId`,
        opId,
        message: `跨页入口元素「${el.label || idLabel}」缺少非空 targetPageId。`,
        suggestion: '指定要跳转的目标页面 ID。',
      });
    }
  } else if (el.kind === 'prop_indicator') {
    if (!isNonEmptyString(el.stateKey) || !isPlainObject(el.valueLabels)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: basePath,
        opId,
        message: `状态指示器「${el.label || idLabel}」必须包含非空 stateKey 与对象格式的 valueLabels。`,
        suggestion: '补全 stateKey 与 valueLabels 映射表。',
      });
    }
  }
}

export function validateWorkDocument(doc: WorkDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!isPlainObject(doc)) {
    return [
      {
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: 'root',
        message: '作品文档为空或不是合法对象。',
        suggestion: '请提供符合 WorkDocument schemaVersion 1.0 的 JSON。',
      },
    ];
  }

  if (!isNonEmptyString(doc.title)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'title',
      message: '作品标题不能为空。',
      suggestion: '请设置非空作品标题。',
    });
  }

  if (!isPlainObject(doc.character) || !isNonEmptyString(doc.character.name) || !isNonEmptyString(doc.character.systemPersona)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'character',
      message: '角色缺少名称 (name) 或系统人设 (systemPersona)。',
      suggestion: '补全角色设定后再提交。',
    });
  }

  if (!isPlainObject(doc.opening)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'opening',
      message: '缺少合法的 opening 开场配置对象。',
      suggestion: '补全 opening（entryPageId, firstMessage, initialState）。',
    });
  } else if (!isPlainObject(doc.opening.initialState)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'opening.initialState',
      message: 'opening.initialState 必须是键值对对象。',
      suggestion: '提供如 { "affection": 50 } 的初始运行态对象。',
    });
  }

  if (!isPlainObject(doc.pages)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'pages',
      message: 'pages 必须是以页面 ID 为键的对象。',
      suggestion: '至少配置一个入口页面（如 dm_chat）。',
    });
  }

  if (!isPlainObject(doc.actions)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'actions',
      message: 'actions 必须是以 actionId 为键的对象（可为空对象 {}）。',
      suggestion: '将 actions 设为对象格式。',
    });
  }

  if (!Array.isArray(doc.worldbook)) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'worldbook',
      message: 'worldbook 必须是条目数组（可为空数组 []）。',
      suggestion: '将 worldbook 设为数组格式。',
    });
  }

  const pagesObj = isPlainObject(doc.pages) ? (doc.pages as Record<string, PageNode>) : {};
  const actionsObj = isPlainObject(doc.actions) ? doc.actions : {};
  const worldbookArr = Array.isArray(doc.worldbook) ? doc.worldbook : [];

  if (isPlainObject(doc.opening) && !pagesObj[doc.opening.entryPageId]) {
    issues.push({
      code: 'DANGLING_PAGE_REF',
      gate: 'ref_integrity',
      path: 'opening.entryPageId',
      message: `开场入口页面 "${String(doc.opening.entryPageId)}" 不存在于 pages 定义中。`,
      suggestion: '将 opening.entryPageId 指向已存在的页面（如 dm_chat）。',
    });
  }

  const pageIds = new Set(Object.keys(pagesObj));
  const actionIds = new Set(Object.keys(actionsObj));

  for (const [pageId, page] of Object.entries(pagesObj)) {
    if (!isPlainObject(page)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `pages.${pageId}`,
        message: `页面 "${pageId}" 定义必须是对象。`,
        suggestion: '修正页面节点结构。',
      });
      continue;
    }
    if (!isNonEmptyString(page.title)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `pages.${pageId}.title`,
        message: `页面 "${pageId}" 缺少标题。`,
        suggestion: '为页面补充 title 字段。',
      });
    }
    if (!VALID_LAYOUT_TYPES.has(String(page.layoutType))) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `pages.${pageId}.layoutType`,
        message: `页面 "${pageId}" 的 layoutType="${String(page.layoutType)}" 非法，仅支持 dm_chat | scene_hotspot。`,
        suggestion: '修改 layoutType 为 dm_chat 或 scene_hotspot。',
      });
    }
    if (page.headerNav !== undefined && !Array.isArray(page.headerNav)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `pages.${pageId}.headerNav`,
        message: `页面 "${pageId}" 的 headerNav 必须是数组。`,
        suggestion: '将 headerNav 修正为 PageNavTrigger[] 数组。',
      });
    } else {
      for (const nav of page.headerNav || []) {
        if (!isPlainObject(nav) || !isNonEmptyString(nav.id) || !isNonEmptyString(nav.label) || !isNonEmptyString(nav.targetPageId)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: `pages.${pageId}.headerNav`,
            message: `页面 "${pageId}" 存在缺少 id/label/targetPageId 的导航项。`,
            suggestion: '补全导航项字段。',
          });
        } else if (!pageIds.has(nav.targetPageId)) {
          issues.push({
            code: 'DANGLING_PAGE_REF',
            gate: 'ref_integrity',
            path: `pages.${pageId}.headerNav.${nav.id}.targetPageId`,
            message: `导航入口「${nav.label}」指向不存在的目标页面 "${nav.targetPageId}"。`,
            suggestion: `将 targetPageId 修改为已有页面（${Array.from(pageIds).join(' / ')}）或在同一补丁中创建该页面。`,
          });
        }
      }
    }

    if (!Array.isArray(page.elements)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `pages.${pageId}.elements`,
        message: `页面 "${pageId}" 缺少合法的 elements 数组。`,
        suggestion: '将 elements 设为 PageElement[] 数组。',
      });
      continue;
    }

    for (const el of page.elements) {
      validatePageElementSchema(el, pageId, issues);
      if (!isPlainObject(el)) continue;
      if (
        (el.kind === 'button' || el.kind === 'hotspot') &&
        isNonEmptyString(el.actionId) &&
        !actionIds.has(el.actionId)
      ) {
        issues.push({
          code: 'DANGLING_ACTION_REF',
          gate: 'ref_integrity',
          path: `pages.${pageId}.elements.${el.id}.actionId`,
          message: `元素「${el.label}」引用了不存在的动作 actionId: "${el.actionId}"。`,
          suggestion:
            actionIds.size > 0
              ? `请将其改为已定义动作（${Array.from(actionIds).join(' / ')}），或在 actions 中新增 "${el.actionId}"。`
              : `请先在 actions 动作库中定义 "${el.actionId}"。`,
        });
      }
      if (
        el.kind === 'header_entry' &&
        isNonEmptyString(el.targetPageId) &&
        !pageIds.has(el.targetPageId)
      ) {
        issues.push({
          code: 'DANGLING_PAGE_REF',
          gate: 'ref_integrity',
          path: `pages.${pageId}.elements.${el.id}.targetPageId`,
          message: `页面跳转元素「${el.label}」引用了不存在的页面 "${el.targetPageId}"。`,
          suggestion: `请修改 targetPageId 为已存在页面（${Array.from(pageIds).join(' / ')}）。`,
        });
      }
    }
  }

  for (const [actionId, action] of Object.entries(actionsObj)) {
    if (!isPlainObject(action)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `actions.${actionId}`,
        message: `动作 "${actionId}" 定义必须是对象。`,
        suggestion: '修正动作定义结构。',
      });
      continue;
    }
    if (!isNonEmptyString(action.label)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `actions.${actionId}.label`,
        message: `动作 "${actionId}" 缺少 label。`,
        suggestion: '填写动作名称。',
      });
    }
    if (!Array.isArray(action.stateMutations)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `actions.${actionId}.stateMutations`,
        message: `动作 "${actionId}" 缺少 stateMutations 数组。`,
        suggestion: '提供状态变更列表（可为空数组 []）。',
      });
    } else {
      for (const mut of action.stateMutations) {
        if (!isPlainObject(mut) || !isNonEmptyString(mut.key) || !VALID_MUTATION_OPS.has(String(mut.op))) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: `actions.${actionId}.stateMutations`,
            message: `动作 "${actionId}" 包含非法的 stateMutation 项。`,
            suggestion: '每条 mutation 须含非空 key 且 op 为 set/inc/toggle。',
          });
        }
      }
    }
    if (!isPlainObject(action.eventMessage) || !isNonEmptyString(action.eventMessage.detailTemplate)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `actions.${actionId}.eventMessage`,
        message: `动作 "${actionId}" 缺少 eventMessage.detailTemplate。`,
        suggestion: '补全场景事件文案模板。',
      });
    }
    if (!isPlainObject(action.feedback) || !isNonEmptyString(action.feedback.toastText)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `actions.${actionId}.feedback`,
        message: `动作 "${actionId}" 缺少 feedback.toastText。`,
        suggestion: '补全动作执行后的 Toast 反馈文案。',
      });
    } else if (action.feedback.navigateToPageId && !pageIds.has(action.feedback.navigateToPageId)) {
      issues.push({
        code: 'DANGLING_PAGE_REF',
        gate: 'ref_integrity',
        path: `actions.${actionId}.feedback.navigateToPageId`,
        message: `动作 "${actionId}" 的跳转目标页面 "${action.feedback.navigateToPageId}" 不存在。`,
        suggestion: `改为已存在页面或留空。`,
      });
    }
  }

  for (let i = 0; i < worldbookArr.length; i += 1) {
    const wb = worldbookArr[i];
    if (!isPlainObject(wb)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `worldbook[${i}]`,
        message: `世界书第 ${i + 1} 项不是合法对象。`,
        suggestion: '修正世界书条目对象结构。',
      });
      continue;
    }
    const wbPath = `worldbook.${isNonEmptyString(wb.id) ? wb.id : i}`;
    if (!isNonEmptyString(wb.id) || !isNonEmptyString(wb.title) || !isNonEmptyString(wb.content)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: wbPath,
        message: `世界书条目「${wb.title || wb.id || '未命名'}」缺少 id、title 或 content。`,
        suggestion: '补全世界书标题与正文内容。',
      });
    }
    if (typeof wb.enabled !== 'boolean' || typeof wb.priority !== 'number' || !Number.isFinite(wb.priority)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: wbPath,
        message: `世界书条目「${wb.title || wb.id}」的 enabled (boolean) 或 priority (number) 非法。`,
        suggestion: '确保 enabled 为布尔值、priority 为有限数字。',
      });
    }
    if (
      !isPlainObject(wb.activation) ||
      !VALID_WB_MODES.has(String(wb.activation.mode)) ||
      !Array.isArray(wb.activation.keywords)
    ) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `${wbPath}.activation`,
        message: `世界书条目「${wb.title || wb.id}」缺少合法的 activation（需要 mode 与 keywords 数组）。`,
        suggestion: '示例：{ "mode": "keyword_any", "keywords": ["夜宵"], "minKeywordMatches": 1, "matchTarget": "latest_user_input" }。',
      });
    } else if (Array.isArray(wb.activation.statePredicates)) {
      for (const pred of wb.activation.statePredicates) {
        validatePredicateShape(pred, `${wbPath}.activation.statePredicates`, issues);
      }
    }
  }

  return issues;
}

/**
 * Defensive dry-run apply helper used by validatePatchProposal so cross-op references
 * (e.g., adding a page and adding a nav trigger to that page in the same batch)
 * validate cleanly while malformed LLM ops emit SCHEMA_INVALID instead of throwing.
 */
function dryRunApplyOps(doc: WorkDocument, ops: PatchOp[], issues: ValidationIssue[]): WorkDocument {
  const draft = structuredClone(doc);

  for (let idx = 0; idx < ops.length; idx += 1) {
    const opRaw = ops[idx] as unknown;
    if (!isPlainObject(opRaw)) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: `proposal.ops[${idx}]`,
        message: `第 ${idx + 1} 条补丁操作不是合法对象。`,
        suggestion: '检查模型返回的 PatchOp JSON 结构。',
      });
      continue;
    }

    const op = opRaw as unknown as PatchOp;
    const opId = isNonEmptyString(op.opId) ? op.opId : `op_${idx}`;
    const opPath = isNonEmptyString(op.path) ? op.path : `proposal.ops[${idx}]`;
    const rootSegment = (typeof op.root === 'string' && op.root.trim())
      ? op.root.trim()
      : opPath.split('.')[0].trim();

    if (!isAllowedPatchRoot(rootSegment)) {
      continue;
    }

    if (!VALID_PATCH_OP_TYPES.has(String(op.type))) {
      issues.push({
        code: 'SCHEMA_INVALID',
        gate: 'schema_and_coords',
        path: opPath,
        opId,
        message: `未知补丁操作类型 type="${String(op.type)}"。`,
        suggestion: '仅支持受限白名单 PatchOp 类型。',
      });
      continue;
    }

    switch (op.type) {
      case 'upsert_page': {
        if (!isPlainObject(op.page) || !isNonEmptyString(op.page.id)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'upsert_page 缺少合法的 page 对象或其 page.id。',
            suggestion: '在 op.page 中提供完整的 PageNode（含 id, title, layoutType, elements）。',
          });
          break;
        }
        draft.pages[op.page.id] = structuredClone(op.page);
        break;
      }
      case 'patch_page_nav': {
        if (!isNonEmptyString(op.pageId) || !Array.isArray(op.headerNav)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'patch_page_nav 缺少非空 pageId 或 headerNav 数组。',
            suggestion: '提供 pageId 与 PageNavTrigger[] 数组。',
          });
          break;
        }
        const page = draft.pages[op.pageId];
        if (!page) {
          issues.push({
            code: 'DANGLING_PAGE_REF',
            gate: 'ref_integrity',
            path: opPath,
            opId,
            message: `patch_page_nav 目标页面 "${op.pageId}" 不存在。`,
            suggestion: `先创建页面 "${op.pageId}" 或修正目标页面 ID。`,
          });
        } else {
          page.headerNav = structuredClone(op.headerNav);
        }
        break;
      }
      case 'upsert_page_element': {
        if (!isNonEmptyString(op.pageId) || !isPlainObject(op.element) || !isNonEmptyString(op.element.id)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'upsert_page_element 缺少 pageId 或合法的 element（含 id、kind、label）。',
            suggestion: '补全 op.pageId 与 op.element 字段。',
          });
          break;
        }
        const page = draft.pages[op.pageId];
        if (!page) {
          issues.push({
            code: 'DANGLING_PAGE_REF',
            gate: 'ref_integrity',
            path: opPath,
            opId,
            message: `upsert_page_element 目标页面 "${op.pageId}" 不存在。`,
            suggestion: `请先创建页面 "${op.pageId}"。`,
          });
        } else {
          if (!Array.isArray(page.elements)) page.elements = [];
          const idxEl = page.elements.findIndex((e) => e.id === op.element.id);
          if (idxEl >= 0) {
            page.elements[idxEl] = structuredClone(op.element);
          } else {
            page.elements.push(structuredClone(op.element));
          }
        }
        break;
      }
      case 'replace_page_element': {
        if (
          !isNonEmptyString(op.pageId) ||
          !isNonEmptyString(op.targetElementId) ||
          !isPlainObject(op.element) ||
          !isNonEmptyString(op.element.id)
        ) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'replace_page_element 缺少 pageId、targetElementId 或合法的 element 对象。',
            suggestion: '补全目标页面、待替换元素 ID 与新元素定义。',
          });
          break;
        }
        const page: PageNode | undefined = draft.pages[op.pageId];
        if (!page) {
          issues.push({
            code: 'DANGLING_PAGE_REF',
            gate: 'ref_integrity',
            path: opPath,
            opId,
            message: `replace_page_element 目标页面 "${op.pageId}" 不存在。`,
            suggestion: `先确认页面 "${op.pageId}" 存在。`,
          });
        } else {
          const list = Array.isArray(page.elements) ? page.elements : [];
          const idxEl = list.findIndex((e) => e.id === op.targetElementId);
          if (idxEl < 0) {
            issues.push({
              code: 'SCHEMA_INVALID',
              gate: 'schema_and_coords',
              path: opPath,
              opId,
              message: `页面 "${op.pageId}" 中未找到待替换元素 "${op.targetElementId}"。`,
              suggestion: '请先在目标版本上重新定位元素（例如切换到含按钮的 v2.0，或使用 upsert_page_element）。',
            });
          } else {
            list[idxEl] = structuredClone(op.element);
          }
        }
        break;
      }
      case 'remove_page_element': {
        if (!isNonEmptyString(op.pageId) || !isNonEmptyString(op.targetElementId)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'remove_page_element 缺少 pageId 或 targetElementId。',
            suggestion: '补全目标页面 ID 与元素 ID。',
          });
          break;
        }
        const page = draft.pages[op.pageId];
        if (!page) {
          issues.push({
            code: 'DANGLING_PAGE_REF',
            gate: 'ref_integrity',
            path: opPath,
            opId,
            message: `remove_page_element 目标页面 "${op.pageId}" 不存在。`,
            suggestion: '检查 pageId。',
          });
        } else if (Array.isArray(page.elements)) {
          page.elements = page.elements.filter((e) => e.id !== op.targetElementId);
        }
        break;
      }
      case 'upsert_action': {
        if (!isPlainObject(op.action) || !isNonEmptyString(op.action.id)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'upsert_action 缺少合法的 action 对象或其 action.id。',
            suggestion: '在 op.action 中提供完整的 ActionDef。',
          });
          break;
        }
        draft.actions[op.action.id] = structuredClone(op.action);
        break;
      }
      case 'upsert_worldbook': {
        if (!isPlainObject(op.entry) || !isNonEmptyString(op.entry.id)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'upsert_worldbook 缺少合法的 entry 对象或其 entry.id。',
            suggestion: '在 op.entry 中提供完整的 WorldbookEntry（含 id, title, enabled, priority, activation, content）。',
          });
          break;
        }
        const idxWb = draft.worldbook.findIndex((w) => w.id === op.entry.id);
        if (idxWb >= 0) {
          draft.worldbook[idxWb] = structuredClone(op.entry);
        } else {
          draft.worldbook.unshift(structuredClone(op.entry));
        }
        break;
      }
      case 'remove_worldbook': {
        if (!isNonEmptyString(op.entryId)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'remove_worldbook 缺少 entryId。',
            suggestion: '指定要移除的世界书条目 ID。',
          });
          break;
        }
        draft.worldbook = draft.worldbook.filter((w) => w.id !== op.entryId);
        break;
      }
      case 'update_character': {
        if (!isPlainObject(op.patch)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'update_character 缺少对象格式的 patch 字段。',
            suggestion: '提供如 { "statusLine": "..." } 的 patch 对象。',
          });
          break;
        }
        draft.character = { ...draft.character, ...structuredClone(op.patch) };
        break;
      }
      case 'update_opening': {
        if (!isPlainObject(op.patch)) {
          issues.push({
            code: 'SCHEMA_INVALID',
            gate: 'schema_and_coords',
            path: opPath,
            opId,
            message: 'update_opening 缺少对象格式的 patch 字段。',
            suggestion: '提供如 { "firstMessage": "..." } 的 patch 对象。',
          });
          break;
        }
        const nextInitialState = isPlainObject(op.patch.initialState)
          ? { ...draft.opening.initialState, ...structuredClone(op.patch.initialState) }
          : draft.opening.initialState;
        draft.opening = {
          ...draft.opening,
          ...structuredClone(op.patch),
          initialState: nextInitialState,
        };
        break;
      }
      case 'raw_set': {
        issues.push({
          code: 'DISALLOWED_ROOT',
          gate: 'patch_scope',
          path: opPath,
          opId,
          message: `禁止执行非结构化任意写入操作 raw_set ("${opPath}")。`,
          suggestion: '请使用白名单内的受限结构化 PatchOp 修改作品定义。',
        });
        break;
      }
    }
  }

  return draft;
}

export function validatePatchProposal(
  currentDoc: WorkDocument,
  proposal: PatchProposal,
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!isPlainObject(proposal)) {
    return {
      valid: false,
      issues: [
        {
          code: 'SCHEMA_INVALID',
          gate: 'schema_and_coords',
          path: 'proposal',
          message: '补丁提案对象非法。',
          suggestion: '重新生成结构化补丁提案。',
        },
      ],
      gates: [
        { id: 'optimistic_lock', label: '① 乐观锁版本校验', passed: false, detail: '提案为空' },
        { id: 'patch_scope', label: '② 白名单修改边界', passed: false, detail: '提案为空' },
        { id: 'ref_integrity', label: '③ 页面/动作引用完整性', passed: false, detail: '提案为空' },
        { id: 'schema_and_coords', label: '④ Schema 与热区坐标校验', passed: false, detail: '提案结构非法' },
      ],
    };
  }

  // Gate 1: Optimistic lock (baseVersionId must match current draft versionId)
  if (proposal.baseVersionId !== currentDoc.versionId) {
    issues.push({
      code: 'STALE_BASE_VERSION',
      gate: 'optimistic_lock',
      path: 'proposal.baseVersionId',
      message: `草稿版本冲突：该补丁基于 ${proposal.baseVersionId} 生成，但当前活动草稿已是 ${currentDoc.versionId}，已拒绝直接覆盖以防丢失变更。`,
      suggestion: '点击「基于最新草稿重新生成补丁」安全变基，或放弃本次补丁。',
    });
  }

  // Gate 2: Whitelist Patch Scope (ALLOWED_PATCH_ROOTS)
  const ops = Array.isArray(proposal.ops) ? proposal.ops : [];
  if (ops.length === 0) {
    issues.push({
      code: 'SCHEMA_INVALID',
      gate: 'schema_and_coords',
      path: 'proposal.ops',
      message: '补丁提案不包含任何可执行的 PatchOp。',
      suggestion: '重新描述修改意图，让 Agent 生成至少 1 条有效补丁操作。',
    });
  }

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i] as unknown;
    if (!isPlainObject(op)) continue;
    const rawPath = typeof op.path === 'string' ? op.path : '';
    const rootSegment = (typeof op.root === 'string' && op.root.trim())
      ? op.root.trim()
      : rawPath.split('.')[0].trim();
    if (!isAllowedPatchRoot(rootSegment)) {
      issues.push({
        code: 'DISALLOWED_ROOT',
        gate: 'patch_scope',
        path: rawPath || rootSegment || `proposal.ops[${i}]`,
        opId: typeof op.opId === 'string' ? op.opId : `op_${i}`,
        message: `越界修改被拦截：禁止 Agent 写入根路径 "${rootSegment || '(空)'}"（仅允许 ${ALLOWED_PATCH_ROOTS.join(' / ')}）。运行时会话与历史版本受隔离保护。`,
        suggestion: '移出对运行时状态或历史版本的写入操作，仅修改作品定义资产。',
      });
    }
  }

  // Dry-run valid-root ops and check Gate 3 (ref integrity) & Gate 4 (schema & coords)
  const simulatedDoc = dryRunApplyOps(currentDoc, ops, issues);
  const docIssues = validateWorkDocument(simulatedDoc);
  issues.push(...docIssues);

  const lockIssues = issues.filter((i) => i.gate === 'optimistic_lock');
  const scopeIssues = issues.filter((i) => i.gate === 'patch_scope');
  const refIssues = issues.filter((i) => i.gate === 'ref_integrity');
  const schemaIssues = issues.filter((i) => i.gate === 'schema_and_coords');

  const gates: ValidationGateStatus[] = [
    {
      id: 'optimistic_lock',
      label: '① 乐观锁版本校验',
      passed: lockIssues.length === 0,
      detail:
        lockIssues.length === 0
          ? `baseVersionId (${proposal.baseVersionId}) === 当前草稿 (${currentDoc.versionId})`
          : lockIssues[0].message,
    },
    {
      id: 'patch_scope',
      label: '② 白名单修改边界',
      passed: scopeIssues.length === 0,
      detail:
        scopeIssues.length === 0
          ? `全部 ${ops.length} 条操作均落在 ALLOWED_PATCH_ROOTS 内，零越界`
          : scopeIssues[0].message,
    },
    {
      id: 'ref_integrity',
      label: '③ 页面/动作引用完整性',
      passed: refIssues.length === 0,
      detail:
        refIssues.length === 0
          ? '所有 actionId 与 targetPageId 均闭环可解析，无悬空引用'
          : refIssues[0].message,
    },
    {
      id: 'schema_and_coords',
      label: '④ Schema 与热区坐标校验',
      passed: schemaIssues.length === 0,
      detail:
        schemaIssues.length === 0
          ? '字段完整性与热区百分比坐标 (0~100%) 全部合法'
          : schemaIssues[0].message,
    },
  ];

  return {
    valid: issues.length === 0,
    issues,
    gates,
  };
}
