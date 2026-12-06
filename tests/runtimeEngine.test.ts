import { describe, expect, it } from 'vitest';
import { createSeedVersions } from '../src/data/seedWork';
import { simulateCharacterReply } from '../src/engine/llmClient';
import {
  buildTurnContext,
  commitChatTurn,
  createRuntimeSession,
  executeSceneAction,
  navigateToPage,
} from '../src/engine/runtimeEngine';
import { evaluateWorldbook } from '../src/engine/worldbookMatcher';
import type { WorldbookEntry } from '../src/types/schema';

describe('Player Runtime, Cross-Page State Flow & Worldbook Context Audit', () => {
  const [, recV2, recV21, recV3] = createSeedVersions();

  it('executes complete DM -> living_room -> drop_midnight_snack -> DM -> HIT vs MISS turns', () => {
    const docV3 = recV3.document;
    let session = createRuntimeSession(docV3);

    expect(session.currentPageId).toBe('dm_chat');
    expect(session.state.snackPlaced).toBe(false);
    expect(session.state.affection).toBe(52);

    // 1. Navigate to living room
    session = navigateToPage(docV3, session, 'living_room');
    expect(session.currentPageId).toBe('living_room');

    // 2. Execute drop_midnight_snack on tabletop hotspot
    const actionRes = executeSceneAction(docV3, session, 'drop_midnight_snack');
    expect(actionRes.ok).toBe(true);
    session = actionRes.session;

    expect(session.state.snackPlaced).toBe(true);
    expect(session.state.snackLocation).toBe('living_room_table');
    expect(session.state.suwanMood).toBe('touched');
    expect(session.state.affection).toBe(60);
    expect(session.messages.some((m) => m.role === 'scene_event' && m.actionId === 'drop_midnight_snack')).toBe(
      true,
    );

    // Duplicate trigger rejected cleanly by preconditions
    const dupRes = executeSceneAction(docV3, session, 'drop_midnight_snack');
    expect(dupRes.ok).toBe(false);

    // 3. Return to DM chat
    session = navigateToPage(docV3, session, 'dm_chat');
    expect(session.currentPageId).toBe('dm_chat');

    // 4. Turn A — Worldbook HIT turn
    const hitInput = '刚下播吧？茶几上给你放了海盐热牛奶和布丁夜宵，趁热吃';
    const hitAudit = buildTurnContext(docV3, session, hitInput);

    expect(hitAudit.matchedWorldbookIds).toContain('wb_after_stream_secret');
    expect(hitAudit.skippedWorldbookIds).toContain('wb_shared_flat_rules');
    expect(hitAudit.systemPrompt).toContain('snackPlaced=true');
    expect(hitAudit.systemPrompt).toContain('海盐焦糖布丁');
    expect(
      hitAudit.openaiMessagesPayload.some(
        (m) => m.role === 'user' && m.content.includes('[场景事件记录·living_room]'),
      ),
    ).toBe(true);

    const hitReply = simulateCharacterReply(docV3, hitAudit);
    expect(hitReply).toContain('海盐焦糖布丁');
    expect(hitReply).toContain('榜一大哥');
    session = commitChatTurn(session, hitInput, hitAudit, hitReply);

    // 5. Turn B — Worldbook MISS control turn in the SAME session
    const missInput = '今晚直播最后那把游戏赢了吗？明天上午天气不错你几点起床？';
    const missAudit = buildTurnContext(docV3, session, missInput);

    expect(missAudit.matchedWorldbookIds).toHaveLength(0);
    expect(missAudit.skippedWorldbookIds).toContain('wb_after_stream_secret');
    expect(missAudit.systemPrompt).not.toContain('榜一大哥');
    const secretEval = missAudit.worldbookEvaluations.find(
      (e) => e.entryId === 'wb_after_stream_secret',
    );
    expect(secretEval?.hit).toBe(false);
    expect(secretEval?.reason).toContain('未命中');

    const missReply = simulateCharacterReply(docV3, missAudit);
    expect(missReply).not.toContain('榜一大哥');
    expect(missReply).toContain('夜宵');
  });

  it('maintains identical action runtime behavior between v2.0 (button) and v2.1 (hotspot)', () => {
    const s2 = createRuntimeSession(recV2.document);
    const s21 = createRuntimeSession(recV21.document);

    const r2 = executeSceneAction(recV2.document, s2, 'drop_midnight_snack');
    const r21 = executeSceneAction(recV21.document, s21, 'drop_midnight_snack');

    expect(r2.ok).toBe(true);
    expect(r21.ok).toBe(true);
    expect(r2.session.state).toEqual(r21.session.state);
  });

  it('evaluates worldbook activation modes: keyword_and_state, always, disabled, and pageScope', () => {
    const entries: WorldbookEntry[] = [
      {
        id: 'wb_kw_state',
        title: '关键词+状态联控',
        enabled: true,
        priority: 100,
        activation: {
          mode: 'keyword_and_state',
          keywords: ['夜宵'],
          minKeywordMatches: 1,
          matchTarget: 'latest_user_input',
          statePredicates: [{ key: 'snackPlaced', op: 'eq', value: true }],
        },
        content: '联控正文',
      },
      {
        id: 'wb_always',
        title: '常驻背景',
        enabled: true,
        priority: 80,
        activation: {
          mode: 'always',
          keywords: [],
          minKeywordMatches: 1,
          matchTarget: 'latest_user_input',
        },
        content: '常驻正文',
      },
      {
        id: 'wb_disabled',
        title: '禁用条目',
        enabled: false,
        priority: 90,
        activation: {
          mode: 'always',
          keywords: [],
          minKeywordMatches: 1,
          matchTarget: 'latest_user_input',
        },
        content: '不应注入',
      },
      {
        id: 'wb_room_only',
        title: '仅客厅生效',
        enabled: true,
        priority: 70,
        activation: {
          mode: 'always',
          keywords: [],
          minKeywordMatches: 1,
          matchTarget: 'latest_user_input',
          pageScope: ['living_room'],
        },
        content: '仅客厅正文',
      },
    ];

    // On dm_chat with snackPlaced=false: kw_state misses (state false), always hits, disabled misses, room_only misses
    const eval1 = evaluateWorldbook(entries, '夜宵真香', { snackPlaced: false }, 'dm_chat');
    expect(eval1.find((e) => e.entryId === 'wb_kw_state')?.hit).toBe(false);
    expect(eval1.find((e) => e.entryId === 'wb_always')?.hit).toBe(true);
    expect(eval1.find((e) => e.entryId === 'wb_disabled')?.hit).toBe(false);
    expect(eval1.find((e) => e.entryId === 'wb_room_only')?.hit).toBe(false);

    // On living_room with snackPlaced=true: kw_state hits & room_only hits!
    const eval2 = evaluateWorldbook(entries, '夜宵真香', { snackPlaced: true }, 'living_room');
    expect(eval2.find((e) => e.entryId === 'wb_kw_state')?.hit).toBe(true);
    expect(eval2.find((e) => e.entryId === 'wb_room_only')?.hit).toBe(true);
  });
});
