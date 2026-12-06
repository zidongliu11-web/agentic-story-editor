import type {
  RuntimeState,
  WorldbookEntry,
  WorldbookEvalDetail,
} from '../types/schema';
import { evaluatePredicate } from './validator';

/**
 * Evaluates every WorldbookEntry deterministically against the latest user turn,
 * current RuntimeState, and active page.
 *
 * Returns detailed HIT / MISS verdicts for EVERY entry so the Context Inspector
 * can transparently audit what entered the LLM prompt and why.
 */
export function evaluateWorldbook(
  entries: WorldbookEntry[],
  userInput: string,
  runtimeState: RuntimeState,
  currentPageId = 'dm_chat',
  recentEventText = '',
): WorldbookEvalDetail[] {
  const sorted = [...entries].sort((a, b) => b.priority - a.priority);
  const inputLower = userInput.toLowerCase();
  const combinedLower = `${userInput}\n${recentEventText}`.toLowerCase();

  return sorted.map((entry): WorldbookEvalDetail => {
    const { activation } = entry;
    const minMatches = Math.max(1, activation.minKeywordMatches || 1);

    if (!entry.enabled) {
      return {
        entryId: entry.id,
        title: entry.title,
        priority: entry.priority,
        enabled: false,
        hit: false,
        mode: activation.mode,
        matchedKeywords: [],
        requiredKeywords: activation.keywords,
        minKeywordMatches: minMatches,
        stateCheckPassed: true,
        stateDetails: [],
        pageScopePassed: true,
        reason: '条目已禁用 (enabled=false)，本轮跳过注入。',
      };
    }

    // 1. Page scope check
    const pageScopePassed =
      !activation.pageScope ||
      activation.pageScope.length === 0 ||
      activation.pageScope.includes(currentPageId);

    // 2. State predicate checks
    const stateDetails: string[] = [];
    let stateCheckPassed = true;
    for (const pred of activation.statePredicates || []) {
      const ok = evaluatePredicate(pred, runtimeState);
      const actual = runtimeState[pred.key];
      stateDetails.push(
        `${pred.key} ${pred.op} ${String(pred.value ?? '')} (当前=${String(actual)}) => ${ok ? '通过' : '未满足'}`,
      );
      if (!ok) {
        stateCheckPassed = false;
      }
    }

    // 3. Keyword checks
    const scanText =
      activation.matchTarget === 'latest_user_and_events' ? combinedLower : inputLower;
    const matchedKeywords = activation.keywords.filter((kw) => {
      const cleaned = kw.trim().toLowerCase();
      return cleaned.length > 0 && scanText.includes(cleaned);
    });

    if (!pageScopePassed) {
      return {
        entryId: entry.id,
        title: entry.title,
        priority: entry.priority,
        enabled: true,
        hit: false,
        mode: activation.mode,
        matchedKeywords,
        requiredKeywords: activation.keywords,
        minKeywordMatches: minMatches,
        stateCheckPassed,
        stateDetails,
        pageScopePassed: false,
        reason: `当前页面 (${currentPageId}) 不在限定范围 [${activation.pageScope?.join(', ')}] 内，未注入。`,
      };
    }

    let hit = false;
    let reason = '';

    if (activation.mode === 'always') {
      hit = stateCheckPassed;
      reason = hit
        ? '常驻设定 (mode=always) 且状态条件满足，已注入本轮 System Prompt。'
        : `常驻设定但状态条件未满足：${stateDetails.join('；')}。`;
    } else if (activation.mode === 'keyword_any') {
      const kwPassed = matchedKeywords.length >= minMatches;
      hit = kwPassed && stateCheckPassed;
      if (hit) {
        reason = `命中关键词 [${matchedKeywords.join('、')}]（${matchedKeywords.length}/${minMatches}）${
          stateDetails.length ? `且状态条件通过` : ''
        }，已注入本轮 System Prompt。`;
      } else if (!kwPassed) {
        reason = `本轮输入未命中任意触发关键词（要求 ≥ ${minMatches} 个；词表：${activation.keywords.join(' / ')}），已跳过。`;
      } else {
        reason = `命中关键词 [${matchedKeywords.join('、')}]，但状态条件未满足：${stateDetails.join('；')}，已跳过。`;
      }
    } else {
      // keyword_and_state
      const kwPassed = matchedKeywords.length >= minMatches;
      hit = kwPassed && stateCheckPassed;
      if (hit) {
        reason = `同时满足关键词 [${matchedKeywords.join('、')}] 与运行态条件，已注入本轮 System Prompt。`;
      } else if (!kwPassed && !stateCheckPassed) {
        reason = `关键词未命中且状态条件未满足，已跳过。`;
      } else if (!kwPassed) {
        reason = `状态条件已满足，但本轮输入未包含关键词 [${activation.keywords.join(' / ')}]，已跳过。`;
      } else {
        reason = `命中关键词 [${matchedKeywords.join('、')}]，但运行态条件未满足：${stateDetails.join('；')}，已跳过。`;
      }
    }

    return {
      entryId: entry.id,
      title: entry.title,
      priority: entry.priority,
      enabled: true,
      hit,
      mode: activation.mode,
      matchedKeywords,
      requiredKeywords: activation.keywords,
      minKeywordMatches: minMatches,
      stateCheckPassed,
      stateDetails,
      pageScopePassed,
      reason,
      injectedContent: hit ? entry.content : undefined,
    };
  });
}
