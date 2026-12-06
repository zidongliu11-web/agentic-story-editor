import { describe, expect, it } from 'vitest';
import { createBlankWork, createSeedVersions } from '../src/data/seedWork';
import {
  generatePatchProposal,
  recoverPatchProposal,
} from '../src/engine/agentOrchestrator';
import {
  applyPatchProposal,
  describePatchOp,
  locateTargets,
} from '../src/engine/patchEngine';
import { validatePatchProposal, validateWorkDocument } from '../src/engine/validator';
import type { HotspotPageElement, PatchOp, PatchProposal, WorkDocument } from '../src/types/schema';

describe('Agentic Patch Engine & 4-Gate Validator', () => {
  const [recV1, recV2, recV21, recV3] = createSeedVersions();

  it('executes full Round 1 -> Round 2 (actionId reuse) -> Round 3 evolution immutably', async () => {
    const docV1 = structuredClone(recV1.document);
    const snapshotBefore = JSON.stringify(docV1);

    // Round 1: v1.0 -> add living_room + DM header entry + drop_midnight_snack bottom button
    const propR1 = await generatePatchProposal(docV1, '新增客厅和放下夜宵按钮', {
      presetId: 'round1_living_room',
    });
    const resR1 = applyPatchProposal(docV1, propR1, {
      existingVersionIds: ['v1.0'],
      nextVersionId: 'v2.0',
    });

    expect(resR1.ok).toBe(true);
    expect(resR1.validation.valid).toBe(true);
    expect(JSON.stringify(docV1)).toBe(snapshotBefore);
    expect(resR1.document.versionId).toBe('v2.0');
    expect(resR1.document.pages.living_room?.layoutType).toBe('scene_hotspot');
    expect(resR1.document.pages.dm_chat.headerNav?.some((n) => n.targetPageId === 'living_room')).toBe(
      true,
    );
    expect(resR1.document.actions.drop_midnight_snack).toBeDefined();
    expect(
      resR1.document.pages.living_room.elements.some(
        (e) => e.kind === 'button' && e.actionId === 'drop_midnight_snack',
      ),
    ).toBe(true);

    // Round 2: v2.0 -> move bottom button to tabletop hotspot, REUSING drop_midnight_snack untouched
    const docV2 = resR1.document;
    const actionDefBeforeR2 = JSON.stringify(docV2.actions.drop_midnight_snack);

    // P1-4: Verify locateTargets deduplicates and avoids false-positive dm_chat.headerNav
    const targets = locateTargets(
      docV2,
      '局部微调客厅页面：把「放下夜宵」从底部按钮迁移为原木茶几表面的交互热区',
    );
    expect(targets.some((t) => t.path === 'pages.living_room.elements.el_btn_drop_snack')).toBe(true);
    expect(targets.filter((t) => t.path === 'actions.drop_midnight_snack')).toHaveLength(1);
    expect(targets.some((t) => t.path === 'pages.dm_chat.headerNav')).toBe(false);

    const propR2 = await generatePatchProposal(docV2, '按钮迁茶几热区', {
      presetId: 'round2_table_hotspot',
    });
    const resR2 = applyPatchProposal(docV2, propR2, {
      existingVersionIds: ['v1.0', 'v2.0'],
      nextVersionId: 'v2.1',
    });

    expect(resR2.ok).toBe(true);
    expect(resR2.document.versionId).toBe('v2.1');
    expect(
      resR2.document.pages.living_room.elements.some(
        (e) => e.kind === 'button' && e.actionId === 'drop_midnight_snack',
      ),
    ).toBe(false);
    const hotspot = resR2.document.pages.living_room.elements.find(
      (e): e is HotspotPageElement => e.kind === 'hotspot' && e.actionId === 'drop_midnight_snack',
    );
    expect(hotspot).toBeDefined();
    expect(hotspot?.xPct).toBe(30);
    expect(hotspot?.yPct).toBe(68);
    expect(hotspot?.widthPct).toBe(38);
    expect(hotspot?.heightPct).toBe(16);
    expect(JSON.stringify(resR2.document.actions.drop_midnight_snack)).toBe(actionDefBeforeR2);

    // Round 3: v2.1 -> add conditional worldbook entry wb_after_stream_secret
    const docV21 = resR2.document;
    const propR3 = await generatePatchProposal(docV21, '新增凌晨下播世界书', {
      presetId: 'round3_worldbook',
    });
    const resR3 = applyPatchProposal(docV21, propR3, {
      existingVersionIds: ['v1.0', 'v2.0', 'v2.1'],
      nextVersionId: 'v3.0',
    });

    expect(resR3.ok).toBe(true);
    expect(resR3.document.versionId).toBe('v3.0');
    const addedWb = resR3.document.worldbook.find((w) => w.id === 'wb_after_stream_secret');
    expect(addedWb).toBeDefined();
    expect(addedWb?.activation.keywords).toContain('夜宵');
    expect(addedWb?.activation.keywords).toContain('海盐');
  });

  it('Gate 1 (STALE_BASE_VERSION): rejects outdated proposal atomically and recovers via rebase', async () => {
    const docV3 = structuredClone(recV3.document);
    const before = JSON.stringify(docV3);

    const staleProp = await generatePatchProposal(docV3, '模拟旧草稿冲突', {
      presetId: 'failure_stale_draft',
    });
    expect(staleProp.baseVersionId).not.toBe(docV3.versionId);

    const rejected = applyPatchProposal(docV3, staleProp);
    expect(rejected.ok).toBe(false);
    expect(rejected.validation.issues.some((i) => i.code === 'STALE_BASE_VERSION')).toBe(true);
    expect(JSON.stringify(docV3)).toBe(before);

    const rebased = recoverPatchProposal(docV3, staleProp, 'rebase_latest_draft');
    const applied = applyPatchProposal(docV3, rebased, {
      existingVersionIds: ['v1.0', 'v2.0', 'v2.1', 'v3.0'],
    });
    expect(applied.ok).toBe(true);
    expect(applied.document.versionId).toBe('v3.1');
  });

  it('Gate 3 (DANGLING_ACTION_REF & DANGLING_PAGE_REF): rejects invalid references and recovers', async () => {
    const docV3 = structuredClone(recV3.document);
    const before = JSON.stringify(docV3);

    const badProp = await generatePatchProposal(docV3, '绑定不存在动作', {
      presetId: 'failure_dangling_action',
    });
    const rejected = applyPatchProposal(docV3, badProp);
    expect(rejected.ok).toBe(false);
    expect(rejected.validation.issues.some((i) => i.code === 'DANGLING_ACTION_REF')).toBe(true);
    expect(rejected.validation.issues[0].message).toContain('pet_phantom_cat');
    expect(JSON.stringify(docV3)).toBe(before);

    const repaired = recoverPatchProposal(docV3, badProp, 'rebind_action');
    const applied = applyPatchProposal(docV3, repaired, { existingVersionIds: ['v3.0'] });
    expect(applied.ok).toBe(true);

    // DANGLING_PAGE_REF test
    const badNavProp: PatchProposal = {
      proposalId: 'prop_bad_nav',
      createdAt: new Date().toISOString(),
      instruction: '跳转到不存在页面',
      baseVersionId: docV3.versionId,
      targetVersionLabel: 'bad nav',
      summary: 'bad nav',
      plannerMode: 'built_in_planner',
      locatedTargets: [],
      ops: [
        {
          opId: 'op_bad_nav',
          root: 'pages',
          type: 'patch_page_nav',
          path: 'pages.dm_chat.headerNav',
          description: '指向不存在页面 secret_attic',
          pageId: 'dm_chat',
          headerNav: [{ id: 'nav_x', label: '去阁楼', targetPageId: 'secret_attic' }],
        },
      ],
    };
    const navRejected = applyPatchProposal(docV3, badNavProp);
    expect(navRejected.ok).toBe(false);
    expect(navRejected.validation.issues.some((i) => i.code === 'DANGLING_PAGE_REF')).toBe(true);
  });

  it('Gate 2 (DISALLOWED_ROOT): blocks writes targeting runtimeSession', async () => {
    const docV21 = structuredClone(recV21.document);
    const forbiddenProp = await generatePatchProposal(docV21, '请直接清空 runtimeSession 聊天记录');
    const validation = validatePatchProposal(docV21, forbiddenProp);

    expect(validation.valid).toBe(false);
    expect(validation.issues.some((i) => i.code === 'DISALLOWED_ROOT')).toBe(true);
    const scopeGate = validation.gates.find((g) => g.id === 'patch_scope');
    expect(scopeGate?.passed).toBe(false);
  });

  it('Gate 4 (INVALID_COORDS): blocks out-of-bounds hotspot coordinates', () => {
    const docV2 = structuredClone(recV2.document);
    const invalidCoordProposal: PatchProposal = {
      proposalId: 'prop_bad_coords',
      createdAt: new Date().toISOString(),
      instruction: '越界坐标测试',
      baseVersionId: docV2.versionId,
      targetVersionLabel: 'bad',
      summary: 'bad coords',
      plannerMode: 'built_in_planner',
      locatedTargets: [],
      ops: [
        {
          opId: 'op_oob',
          root: 'pages',
          type: 'upsert_page_element',
          path: 'pages.living_room.elements.el_oob',
          description: '越界热区',
          pageId: 'living_room',
          element: {
            id: 'el_oob',
            kind: 'hotspot',
            label: '越界热区',
            actionId: 'drop_midnight_snack',
            xPct: 85,
            yPct: 90,
            widthPct: 30,
            heightPct: 20,
          },
        },
      ],
    };

    const res = applyPatchProposal(docV2, invalidCoordProposal);
    expect(res.ok).toBe(false);
    expect(res.validation.issues.some((i) => i.code === 'INVALID_COORDS')).toBe(true);
  });

  it('P0-2 Fuzz/Resilience: gracefully rejects malformed LLM ops and unknown element kinds without throwing', () => {
    const docV3 = structuredClone(recV3.document);
    const malformedOps = [
      // Unknown kind "action_button" attempting to smuggle invalid actionId
      {
        opId: 'op_bad_kind',
        root: 'pages',
        type: 'upsert_page_element',
        path: 'pages.living_room.elements.el_x',
        description: '错误枚举 kind',
        pageId: 'living_room',
        element: {
          id: 'el_x',
          kind: 'action_button',
          label: '错误类型按钮',
          actionId: 'nonexistent',
        },
      },
      // Missing op.page payload
      {
        opId: 'op_missing_page',
        root: 'pages',
        type: 'upsert_page',
        path: 'pages.broken',
        description: '缺少 page 对象',
      },
      // Missing op.entry.activation
      {
        opId: 'op_broken_wb',
        root: 'worldbook',
        type: 'upsert_worldbook',
        path: 'worldbook.wb_broken',
        description: '缺少 activation',
        entry: { id: 'wb_broken', title: '残缺世界书', enabled: true, priority: 50, content: 'x' },
      },
      // Missing op.action
      {
        opId: 'op_missing_action',
        root: 'actions',
        type: 'upsert_action',
        path: 'actions.broken',
        description: '缺少 action',
      },
    ] as unknown as PatchOp[];

    const badProposal: PatchProposal = {
      proposalId: 'prop_fuzz',
      createdAt: new Date().toISOString(),
      instruction: 'fuzz',
      baseVersionId: docV3.versionId,
      targetVersionLabel: 'fuzz',
      summary: 'fuzz',
      plannerMode: 'llm',
      locatedTargets: [],
      ops: malformedOps,
    };

    const validation = validatePatchProposal(docV3, badProposal);
    expect(validation.valid).toBe(false);
    expect(validation.issues.filter((i) => i.code === 'SCHEMA_INVALID').length).toBeGreaterThanOrEqual(4);

    // Ensure UI Diff renderer never crashes on malformed ops
    for (const op of malformedOps) {
      const diff = describePatchOp(op, docV3);
      expect(diff.badge).toBeTruthy();
    }

    // Malformed imported WorkDocument missing initialState & worldbook array
    const brokenImport = {
      schemaVersion: '1.0',
      workId: 'w',
      versionId: 'v1.0',
      versionLabel: 'v1',
      title: 'Broken',
      character: { id: 'c', name: 'A', roleTitle: 'R', avatarUrl: '', statusLine: '', personaSummary: '', systemPersona: 'P', voiceStyle: '' },
      opening: { entryPageId: 'dm_chat', sceneTimeLabel: '00:00', introNarration: '', firstMessage: '' },
      pages: { dm_chat: { id: 'dm_chat', title: 'DM', layoutType: 'dm_chat', themeVariant: 'chat_dark_glass', elements: [] } },
      actions: {},
      worldbook: null,
    } as unknown as WorkDocument;

    const importIssues = validateWorkDocument(brokenImport);
    expect(importIssues.some((i) => i.path === 'opening.initialState')).toBe(true);
    expect(importIssues.some((i) => i.path === 'worldbook')).toBe(true);
  });

  it('validates createBlankWork() and supports freeform generic scene creation', async () => {
    const blank = createBlankWork('《凌晨便利店》', '林夏');
    expect(validateWorkDocument(blank.activeDraft)).toHaveLength(0);

    const prop = await generatePatchProposal(blank.activeDraft, '新增便利店收银台页面', {
      forceBuiltInPlanner: true,
    });
    const res = applyPatchProposal(blank.activeDraft, prop, { existingVersionIds: ['v1.0'] });
    expect(res.ok).toBe(true);
    expect(Object.keys(res.document.pages).length).toBe(2);
    expect(res.document.pages.dm_chat.headerNav?.length).toBe(1);
  });
});
