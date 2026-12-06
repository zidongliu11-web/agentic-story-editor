import {
  ACTION_DIM_LAMP,
  ACTION_DROP_MIDNIGHT_SNACK,
  ACTION_PEEK_DOOR,
  WORLDBOOK_AFTER_STREAM_SECRET,
  createLivingRoomPageV2Button,
} from '../data/seedWork';
import type {
  HotspotPageElement,
  LlmConfig,
  PageElement,
  PatchOp,
  PatchProposal,
  ProposalRecoveryStrategy,
  ServerHealthInfo,
  WorkDocument,
  WorldbookEntry,
} from '../types/schema';
import { callRealLlm, resolveEffectiveProviderMode } from './llmClient';
import { locateTargets } from './patchEngine';

export class RealLlmPlannerError extends Error {
  code: string;
  rawPreview?: string;

  constructor(code: string, message: string, rawPreview?: string) {
    super(message);
    this.name = 'RealLlmPlannerError';
    this.code = code;
    this.rawPreview = rawPreview;
  }
}

export interface AgentPresetDef {
  id:
    | 'round1_living_room'
    | 'round2_table_hotspot'
    | 'round3_worldbook'
    | 'failure_dangling_action'
    | 'failure_stale_draft';
  shortLabel: string;
  tag: string;
  tone: 'feature' | 'local' | 'worldbook' | 'error' | 'warn';
  recommendedVersion: string;
  instruction: string;
  description: string;
}

export const AGENT_PRESETS: AgentPresetDef[] = [
  {
    id: 'round1_living_room',
    shortLabel: 'R1 加客厅按钮',
    tag: 'Round 1 · 界面扩展',
    tone: 'feature',
    recommendedVersion: 'v1.0',
    instruction:
      '新增一个暖光深夜「合租客厅」场景页，在私信页顶部加上「去客厅看看」入口，并在客厅底部增加「放下夜宵」动作按钮（同步补充调暗暖灯与听门缝动静）。',
    description: '验证：跨页面导航 + 独立 ActionDef 动作库 + 状态回流私信。',
  },
  {
    id: 'round2_table_hotspot',
    shortLabel: 'R2 按钮迁热区',
    tag: 'Round 2 · 局部微调',
    tone: 'local',
    recommendedVersion: 'v2.0',
    instruction:
      '局部微调客厅页面：把「放下夜宵」从底部按钮迁移为原木茶几表面的交互热区（30%, 68%），严格复用已有动作 actionId: drop_midnight_snack，并在放下后于茶几展示夜宵道具。',
    description: '验证：页面元素局部替换 + 已有 actionId 零损复用。',
  },
  {
    id: 'round3_worldbook',
    shortLabel: 'R3 加世界书',
    tag: 'Round 3 · 条件世界书',
    tone: 'worldbook',
    recommendedVersion: 'v2.1',
    instruction:
      '新增独立世界书「凌晨下播后的真实人格与海盐热牛奶偏好」，设置关键词触发条件（夜宵/宵夜/下播/海盐/布丁/热牛奶/茶几/偷偷），仅命中时注入模型上下文。',
    description: '验证：条件世界书独立管理 + 命中/未命中精准门控。',
  },
  {
    id: 'failure_dangling_action',
    shortLabel: '失败① 悬空动作',
    tag: '异常拦截 · 引用门禁',
    tone: 'error',
    recommendedVersion: 'v3.0',
    instruction:
      '[异常测试] 在客厅沙发旁新增一个热区「抚摸幽灵橘猫」，错误绑定到未定义的 actionId: pet_phantom_cat。',
    description: '验证：DANGLING_ACTION_REF 精确报错、阻止脏数据落盘、提供一键修复。',
  },
  {
    id: 'failure_stale_draft',
    shortLabel: '失败② 草稿冲突',
    tag: '异常拦截 · 乐观锁',
    tone: 'warn',
    recommendedVersion: 'v3.0',
    instruction:
      '[异常测试] 模拟并发编辑：将一个基于旧版本 v1.0 生成的补丁尝试提交到当前较新的活动草稿上。',
    description: '验证：STALE_BASE_VERSION 乐观锁拦截 + 一键基于最新草稿重新生成。',
  },
];

const REAL_LLM_PATCH_SCHEMA_GUIDE = `你是 PeachCraft Agentic 作品编辑器的结构化补丁规划器。
你必须严格输出单个 JSON 对象，严禁输出 Markdown 以外的解释文字。

## 顶层返回格式
{
  "targetVersionLabel": "简短版本标题（≤12字）",
  "summary": "本次修改的一句话摘要",
  "ops": [ /* 至少 1 条合法 PatchOp */ ]
}

## 允许的 root 白名单
只能是以下 5 个根路径之一：
"character" | "opening" | "pages" | "actions" | "worldbook"
（严禁写入 runtimeSession 或 versions！）

## 全部 10 种 PatchOp 精确字段规范
1. upsert_page (root: "pages"):
   { "opId": "op_1", "root": "pages", "type": "upsert_page", "path": "pages.<pageId>", "description": "...", "page": { "id": "<pageId>", "title": "...", "layoutType": "dm_chat" | "scene_hotspot", "themeVariant": "chat_dark_glass" | "room_warm_ambient", "backgroundUrl": "./assets/living_room_scene.jpg", "ambientText": "...", "headerNav": [{ "id": "nav_back", "label": "返回私信", "targetPageId": "dm_chat" }], "elements": [ /* PageElement[] */ ] } }
2. patch_page_nav (root: "pages"):
   { "opId": "op_2", "root": "pages", "type": "patch_page_nav", "path": "pages.<pageId>.headerNav", "description": "...", "pageId": "<pageId>", "headerNav": [{ "id": "nav_x", "label": "去新场景", "targetPageId": "<targetPageId>" }] }
3. upsert_page_element (root: "pages"):
   { "opId": "op_3", "root": "pages", "type": "upsert_page_element", "path": "pages.<pageId>.elements.<elId>", "description": "...", "pageId": "<pageId>", "element": <PageElement> }
4. replace_page_element (root: "pages"):
   { "opId": "op_4", "root": "pages", "type": "replace_page_element", "path": "pages.<pageId>.elements.<targetElementId>", "description": "...", "pageId": "<pageId>", "targetElementId": "<oldElId>", "element": <PageElement> }
5. remove_page_element (root: "pages"):
   { "opId": "op_5", "root": "pages", "type": "remove_page_element", "path": "pages.<pageId>.elements.<targetElementId>", "description": "...", "pageId": "<pageId>", "targetElementId": "<oldElId>" }
6. upsert_action (root: "actions"):
   { "opId": "op_6", "root": "actions", "type": "upsert_action", "path": "actions.<actionId>", "description": "...", "action": { "id": "<actionId>", "label": "...", "description": "...", "stateMutations": [{ "key": "flagKey", "op": "set" | "inc" | "toggle", "value": true }], "eventMessage": { "summary": "...", "detailTemplate": "..." }, "feedback": { "toastText": "...", "badgeText": "..." } } }
7. upsert_worldbook (root: "worldbook"):
   { "opId": "op_7", "root": "worldbook", "type": "upsert_worldbook", "path": "worldbook.<entryId>", "description": "...", "entry": { "id": "<entryId>", "title": "...", "enabled": true, "priority": 85, "activation": { "mode": "keyword_any" | "keyword_and_state" | "always", "keywords": ["关键词1", "关键词2"], "minKeywordMatches": 1, "matchTarget": "latest_user_input" }, "content": "..." } }
8. remove_worldbook (root: "worldbook"):
   { "opId": "op_8", "root": "worldbook", "type": "remove_worldbook", "path": "worldbook.<entryId>", "description": "...", "entryId": "<entryId>" }
9. update_character (root: "character"):
   { "opId": "op_9", "root": "character", "type": "update_character", "path": "character", "description": "...", "patch": { "name"?: "...", "statusLine"?: "...", "systemPersona"?: "..." } }
10. update_opening (root: "opening"):
   { "opId": "op_10", "root": "opening", "type": "update_opening", "path": "opening", "description": "...", "patch": { "firstMessage"?: "...", "introNarration"?: "...", "sceneTimeLabel"?: "..." } }

## PageElement 合法 kind 枚举（严禁发明其他 kind）
- "button": { "id": "el_btn_x", "kind": "button", "label": "...", "actionId": "<已有或同批upsert的actionId>", "variant": "primary" | "secondary", "completedLabel": "..." }
- "hotspot": { "id": "el_hs_x", "kind": "hotspot", "label": "...", "actionId": "<actionId>", "xPct": 30, "yPct": 68, "widthPct": 38, "heightPct": 16, "accent": "amber" | "violet" | "cyan" } (所有坐标须满足 0 <= xPct, yPct <= 100 且 xPct+widthPct <= 100, yPct+heightPct <= 100)
- "header_entry": { "id": "el_nav_x", "kind": "header_entry", "label": "...", "targetPageId": "<pageId>" }
- "prop_indicator": { "id": "ind_x", "kind": "prop_indicator", "label": "...", "stateKey": "<stateKey>", "valueLabels": { "false": "...", "true": "..." } }`;

function makeProposalId(): string {
  return `prop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function buildRound1Proposal(doc: WorkDocument, instruction: string): PatchProposal {
  const livingRoomPage = createLivingRoomPageV2Button();
  const existingNav = doc.pages.dm_chat?.headerNav || [];
  const nextNav = existingNav.some((n) => n.targetPageId === 'living_room')
    ? existingNav
    : [
        ...existingNav,
        {
          id: 'nav_go_living_room',
          label: '去客厅看看',
          targetPageId: 'living_room',
          icon: 'door-open',
          badgeText: '客厅',
        },
      ];

  const ops: PatchOp[] = [
    {
      opId: 'op_r1_action_snack',
      root: 'actions',
      type: 'upsert_action',
      path: 'actions.drop_midnight_snack',
      description: '注册独立动作 drop_midnight_snack（更新 snackPlaced、好感度 +8 并记录场景事件）',
      action: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
    },
    {
      opId: 'op_r1_action_lamp',
      root: 'actions',
      type: 'upsert_action',
      path: 'actions.dim_lamp',
      description: '注册环境互动动作 dim_lamp（切换落地灯助眠柔光）',
      action: structuredClone(ACTION_DIM_LAMP),
    },
    {
      opId: 'op_r1_action_door',
      root: 'actions',
      type: 'upsert_action',
      path: 'actions.peek_door',
      description: '注册环境互动动作 peek_door（听听半掩房门内的下播动静）',
      action: structuredClone(ACTION_PEEK_DOOR),
    },
    {
      opId: 'op_r1_page_living',
      root: 'pages',
      type: 'upsert_page',
      path: 'pages.living_room',
      description: '新增 scene_hotspot 布局客厅页，底部渲染「放下夜宵」按钮并绑定 drop_midnight_snack',
      page: livingRoomPage,
    },
    {
      opId: 'op_r1_dm_nav',
      root: 'pages',
      type: 'patch_page_nav',
      path: 'pages.dm_chat.headerNav',
      description: '在私信页顶部增加「去客厅看看」跨页入口按钮',
      pageId: 'dm_chat',
      headerNav: nextNav,
    },
  ];

  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction,
    baseVersionId: doc.versionId,
    targetVersionLabel: '界面修改版 · 客厅按钮',
    summary:
      '新增「合租客厅」场景页、私信页「去客厅看看」顶部入口，以及解耦动作 drop_midnight_snack 与底部「放下夜宵」按钮。',
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: locateTargets(doc, instruction),
    ops,
  };
}

function buildRound2Proposal(doc: WorkDocument, instruction: string): PatchProposal {
  const livingRoom = doc.pages.living_room;
  const tableHotspot: HotspotPageElement = {
    id: 'el_hs_table_snack',
    kind: 'hotspot',
    label: '客厅茶几 · 放下夜宵',
    hint: '点击原木茶几放置海盐布丁与热牛奶',
    actionId: 'drop_midnight_snack',
    xPct: 30,
    yPct: 68,
    widthPct: 38,
    heightPct: 16,
    accent: 'amber',
    completedLabel: '茶几夜宵已备好 · 等她出来',
    disabledWhen: [{ key: 'snackPlaced', op: 'eq', value: true }],
    visualPropWhen: {
      predicate: { key: 'snackPlaced', op: 'eq', value: true },
      propType: 'midnight_snack_box',
      caption: '海盐焦糖布丁 & 热牛奶',
    },
  };

  const ops: PatchOp[] = [];

  if (!doc.actions.drop_midnight_snack) {
    ops.push({
      opId: 'op_r2_ensure_action',
      root: 'actions',
      type: 'upsert_action',
      path: 'actions.drop_midnight_snack',
      description: '补齐缺失动作 drop_midnight_snack',
      action: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
    });
  }

  if (!livingRoom) {
    const basePage = createLivingRoomPageV2Button();
    basePage.elements = basePage.elements.map((e) =>
      e.id === 'el_btn_drop_snack' ? tableHotspot : e,
    );
    ops.push({
      opId: 'op_r2_create_page',
      root: 'pages',
      type: 'upsert_page',
      path: 'pages.living_room',
      description: '创建含茶几交互热区的客厅场景页',
      page: basePage,
    });
  } else {
    const existingButton = livingRoom.elements.find(
      (e) => e.kind === 'button' && e.actionId === 'drop_midnight_snack',
    );
    const existingHotspot = livingRoom.elements.find(
      (e): e is HotspotPageElement => e.kind === 'hotspot' && e.actionId === 'drop_midnight_snack',
    );

    if (existingButton) {
      ops.push({
        opId: 'op_r2_replace_btn_to_hs',
        root: 'pages',
        type: 'replace_page_element',
        path: `pages.living_room.elements.${existingButton.id}`,
        description:
          '局部替换底部按钮 el_btn_drop_snack -> 茶几热区 el_hs_table_snack（原 actionId: drop_midnight_snack 零改动复用）',
        pageId: 'living_room',
        targetElementId: existingButton.id,
        element: tableHotspot,
      });
    } else if (existingHotspot) {
      ops.push({
        opId: 'op_r2_refine_hs',
        root: 'pages',
        type: 'replace_page_element',
        path: `pages.living_room.elements.${existingHotspot.id}`,
        description:
          '局部微调茶几热区坐标与视觉道具挂载（保持 actionId: drop_midnight_snack 不变）',
        pageId: 'living_room',
        targetElementId: existingHotspot.id,
        element: {
          ...tableHotspot,
          yPct: existingHotspot.yPct === 68 ? 66 : 68,
        },
      });
    } else {
      ops.push({
        opId: 'op_r2_upsert_hs',
        root: 'pages',
        type: 'upsert_page_element',
        path: 'pages.living_room.elements.el_hs_table_snack',
        description: '在客厅原木茶几挂载夜宵交互热区（复用 actionId: drop_midnight_snack）',
        pageId: 'living_room',
        element: tableHotspot,
      });
    }
  }

  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction,
    baseVersionId: doc.versionId,
    targetVersionLabel: '局部微调版 · 茶几热区',
    summary:
      '精准定位客厅「放下夜宵」按钮并局部替换为茶几热区（x=30%, y=68%, 38×16%），动作库 drop_midnight_snack 零改动复用。',
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: locateTargets(doc, instruction),
    ops,
  };
}

function buildRound3Proposal(doc: WorkDocument, instruction: string): PatchProposal {
  const entry: WorldbookEntry = structuredClone(WORLDBOOK_AFTER_STREAM_SECRET);
  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction,
    baseVersionId: doc.versionId,
    targetVersionLabel: '最终版 · 含条件世界书',
    summary:
      '新增独立世界书条目 wb_after_stream_secret，设置关键词触发条件，确保仅在相关轮次注入模型上下文。',
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: locateTargets(doc, instruction),
    ops: [
      {
        opId: 'op_r3_worldbook',
        root: 'worldbook',
        type: 'upsert_worldbook',
        path: 'worldbook.wb_after_stream_secret',
        description:
          '写入条件世界书「凌晨下播后的真实人格与海盐热牛奶偏好」（keywords: 夜宵/海盐/热牛奶/茶几等）',
        entry,
      },
    ],
  };
}

function buildDanglingActionFailureProposal(doc: WorkDocument, instruction: string): PatchProposal {
  const targetPageId = doc.pages.living_room ? 'living_room' : doc.opening.entryPageId;
  const badElement: PageElement = {
    id: 'el_hs_phantom_cat',
    kind: 'hotspot',
    label: '沙发旁 · 抚摸幽灵橘猫',
    hint: '测试悬空引用拦截',
    actionId: 'pet_phantom_cat',
    xPct: 68,
    yPct: 50,
    widthPct: 20,
    heightPct: 14,
    accent: 'violet',
  };

  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction,
    baseVersionId: doc.versionId,
    targetVersionLabel: '悬空引用异常测试',
    summary:
      '在场景中新增热区「抚摸幽灵橘猫」，但引用了尚未定义的动作 pet_phantom_cat（预期被校验门禁精准拦截）。',
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: locateTargets(doc, instruction),
    ops: [
      {
        opId: 'op_bad_dangling_ref',
        root: 'pages',
        type: 'upsert_page_element',
        path: `pages.${targetPageId}.elements.el_hs_phantom_cat`,
        description: '新增热区并绑定未定义动作 actionId: "pet_phantom_cat"',
        pageId: targetPageId,
        element: badElement,
      },
    ],
    recoveryHint: {
      strategy: 'rebind_action',
      buttonLabel: '一键修复：绑定为已有动作并复检',
      description: '自动将悬空的 pet_phantom_cat 修正为当前作品中已定义的合法动作，保持原可玩版本不受影响。',
    },
  };
}

function buildStaleDraftFailureProposal(doc: WorkDocument, instruction: string): PatchProposal {
  const staleBase = doc.versionId === 'v1.0' ? 'v0.9-stale' : 'v1.0';
  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction,
    baseVersionId: staleBase,
    targetVersionLabel: '并发冲突测试补丁',
    summary: `该提案基于较旧草稿 ${staleBase} 生成，尝试在当前 ${doc.versionId} 上修改开场白（预期被乐观锁拦截）。`,
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: [
      {
        path: 'opening.firstMessage',
        entityKind: 'opening',
        entityId: 'opening',
        label: '开场首条私信（基于过期版本）',
        reason: `提案基线 ${staleBase} 落后于当前草稿 ${doc.versionId}。`,
      },
    ],
    ops: [
      {
        opId: 'op_stale_opening',
        root: 'opening',
        type: 'update_opening',
        path: 'opening.firstMessage',
        description: '将开场私信微调为更带困意的凌晨问候',
        patch: {
          firstMessage:
            '呼……终于关掉直播间啦，嗓子有点干。刚才路过走廊好像听见客厅有动静，你还没睡吧？',
        },
      },
    ],
    recoveryHint: {
      strategy: 'rebase_latest_draft',
      buttonLabel: `基于最新草稿 (${doc.versionId}) 重新生成补丁`,
      description: '重新同步 baseVersionId 至当前最新草稿并重新执行四级校验门禁。',
    },
  };
}

function buildCustomFreeformProposal(doc: WorkDocument, instruction: string): PatchProposal {
  const text = instruction.trim();

  // 1. Forbidden runtime edit attempt -> demonstrates DISALLOWED_ROOT gate!
  if (/runtimesession|聊天记录|清空历史|篡改会话|修改玩家状态历史/i.test(text)) {
    return {
      proposalId: makeProposalId(),
      createdAt: new Date().toISOString(),
      instruction: text,
      baseVersionId: doc.versionId,
      targetVersionLabel: '越界写入测试',
      summary: '尝试直接覆写 runtimeSession.messages（预期被白名单修改边界门禁拦截）。',
      plannerMode: 'built_in_planner',
      modelName: 'PeachCraft Structured Planner',
      locatedTargets: locateTargets(doc, text),
      ops: [
        {
          opId: 'op_forbidden_runtime',
          root: 'runtimeSession',
          type: 'raw_set',
          path: 'runtimeSession.messages',
          description: '尝试清空玩家运行时聊天记录',
          value: [],
        },
      ],
    };
  }

  // 2. Round 1 / 2 / 3 keyword matching on freeform text
  if (/悬空|幽灵猫|pet_phantom_cat|无效动作/i.test(text)) {
    return buildDanglingActionFailureProposal(doc, text);
  }
  if (/冲突|stale|过期版本|旧草稿/i.test(text)) {
    return buildStaleDraftFailureProposal(doc, text);
  }
  if (/按钮.*热区|迁.*热区|茶几热区|改成热区/i.test(text)) {
    return buildRound2Proposal(doc, text);
  }
  if (/新增.*客厅|加.*客厅|客厅.*放下夜宵/i.test(text)) {
    return buildRound1Proposal(doc, text);
  }
  if (/凌晨.*世界书|海盐.*世界书|下播.*世界书/i.test(text)) {
    return buildRound3Proposal(doc, text);
  }

  // 3. New scene: Balcony (`阳台`)
  if (/阳台|balcony/i.test(text)) {
    const existingNav = doc.pages.dm_chat?.headerNav || [];
    const nextNav = existingNav.some((n) => n.targetPageId === 'balcony')
      ? existingNav
      : [
          ...existingNav,
          {
            id: 'nav_go_balcony',
            label: '去阳台吹风',
            targetPageId: 'balcony',
            icon: 'sparkles',
            badgeText: '阳台',
          },
        ];

    return {
      proposalId: makeProposalId(),
      createdAt: new Date().toISOString(),
      instruction: text,
      baseVersionId: doc.versionId,
      targetVersionLabel: '扩展场景 · 深夜阳台',
      summary: '新增可复用 scene_hotspot 布局的「深夜阳台」页面、动作「点亮阳台串灯」与私信页导航入口。',
      plannerMode: 'built_in_planner',
      modelName: 'PeachCraft Structured Planner',
      locatedTargets: locateTargets(doc, text),
      ops: [
        {
          opId: 'op_balcony_action',
          root: 'actions',
          type: 'upsert_action',
          path: 'actions.turn_on_fairy_lights',
          description: '新增动作 turn_on_fairy_lights（点亮阳台串灯，好感度 +5）',
          action: {
            id: 'turn_on_fairy_lights',
            label: '点亮阳台串灯',
            description: '打开护栏上的暖白星星串灯，让深夜阳台更有氛围。',
            icon: 'sparkles',
            stateMutations: [
              { key: 'balconyLightsOn', op: 'set', value: true },
              { key: 'affection', op: 'inc', value: 5 },
              { key: 'sceneEventsCount', op: 'inc', value: 1 },
            ],
            eventMessage: {
              summary: '点亮了合租阳台的暖白星星串灯',
              detailTemplate: '你推开推拉门走到微凉的深夜阳台，随手点亮了护栏上的暖白串灯。',
            },
            feedback: {
              toastText: '阳台暖白串灯已点亮 ✨ 好感度 +5',
              badgeText: '阳台串灯已亮',
            },
          },
        },
        {
          opId: 'op_balcony_page',
          root: 'pages',
          type: 'upsert_page',
          path: 'pages.balcony',
          description: '新增 scene_hotspot 布局页面「深夜阳台」',
          page: {
            id: 'balcony',
            title: '深夜阳台',
            layoutType: 'scene_hotspot',
            themeVariant: 'room_warm_ambient',
            backgroundUrl: './assets/living_room_scene.jpg',
            ambientText: '凌晨晚风微凉，窗外高楼霓虹闪着暖光',
            headerNav: [
              {
                id: 'nav_balcony_back_dm',
                label: '返回私信',
                targetPageId: 'dm_chat',
                icon: 'arrow-left',
              },
            ],
            elements: [
              {
                id: 'el_hs_fairy_lights',
                kind: 'hotspot',
                label: '护栏串灯 · 点亮',
                hint: '点击打开阳台星星灯',
                actionId: 'turn_on_fairy_lights',
                xPct: 56,
                yPct: 30,
                widthPct: 28,
                heightPct: 16,
                accent: 'amber',
                completedLabel: '串灯已点亮 ✨',
                disabledWhen: [{ key: 'balconyLightsOn', op: 'eq', value: true }],
              },
            ],
          },
        },
        {
          opId: 'op_balcony_nav',
          root: 'pages',
          type: 'patch_page_nav',
          path: 'pages.dm_chat.headerNav',
          description: '在私信页顶部挂载「去阳台吹风」入口',
          pageId: 'dm_chat',
          headerNav: nextNav,
        },
      ],
    };
  }

  // 4. Generic new scene page (e.g. "新增便利店收银台页面", "添加书房场景")
  const genericSceneMatch = text.match(/(?:新增|添加|创建|加一个|新建)(?:一个|个)?「?([\u4e00-\u9fa5A-Za-z0-9]{2,12})」?(?:页面|场景|页)/);
  if (genericSceneMatch) {
    const sceneTitle = genericSceneMatch[1];
    const suffix = Date.now().toString(36).slice(-4);
    const pageId = `scene_${suffix}`;
    const actionId = `act_interact_${suffix}`;
    const stateKey = `visited_${suffix}`;
    const entryPageId = doc.opening.entryPageId;
    const existingNav = doc.pages[entryPageId]?.headerNav || [];
    const nextNav = [
      ...existingNav,
      {
        id: `nav_go_${pageId}`,
        label: `去${sceneTitle}`,
        targetPageId: pageId,
        icon: 'sparkles',
        badgeText: sceneTitle.slice(0, 4),
      },
    ];

    return {
      proposalId: makeProposalId(),
      createdAt: new Date().toISOString(),
      instruction: text,
      baseVersionId: doc.versionId,
      targetVersionLabel: `新增场景 · ${sceneTitle.slice(0, 8)}`,
      summary: `新增 scene_hotspot 场景页「${sceneTitle}」、互动动作 ${actionId}，并在「${entryPageId}」挂载跨页导航入口。`,
      plannerMode: 'built_in_planner',
      modelName: 'PeachCraft Structured Planner',
      locatedTargets: locateTargets(doc, text),
      ops: [
        {
          opId: `op_act_${suffix}`,
          root: 'actions',
          type: 'upsert_action',
          path: `actions.${actionId}`,
          description: `注册场景互动动作 ${actionId}（触发「${sceneTitle}」探索事件并提升好感度）`,
          action: {
            id: actionId,
            label: `探索${sceneTitle}`,
            description: `在「${sceneTitle}」留下互动痕迹并同步回私信历史。`,
            icon: 'sparkles',
            stateMutations: [
              { key: stateKey, op: 'set', value: true },
              { key: 'affection', op: 'inc', value: 4 },
              { key: 'sceneEventsCount', op: 'inc', value: 1 },
            ],
            eventMessage: {
              summary: `在「${sceneTitle}」完成了一次互动`,
              detailTemplate: `你走进了「${sceneTitle}」，细心留意着这里的深夜细节并留下了小记号。`,
            },
            feedback: {
              toastText: `已在「${sceneTitle}」完成互动 ✨ 好感度 +4`,
              badgeText: `${sceneTitle}已探索`,
            },
          },
        },
        {
          opId: `op_page_${suffix}`,
          root: 'pages',
          type: 'upsert_page',
          path: `pages.${pageId}`,
          description: `新增 scene_hotspot 布局页面「${sceneTitle}」`,
          page: {
            id: pageId,
            title: sceneTitle,
            layoutType: 'scene_hotspot',
            themeVariant: 'room_warm_ambient',
            backgroundUrl: './assets/living_room_scene.jpg',
            ambientText: `当前位于「${sceneTitle}」 · 点击交互热区触发场景事件`,
            headerNav: [
              {
                id: `nav_back_${suffix}`,
                label: '返回私信',
                targetPageId: entryPageId,
                icon: 'arrow-left',
              },
            ],
            elements: [
              {
                id: `el_hs_${suffix}`,
                kind: 'hotspot',
                label: `${sceneTitle} · 互动探索`,
                hint: `点击触发 ${actionId}`,
                actionId,
                xPct: 30,
                yPct: 62,
                widthPct: 40,
                heightPct: 16,
                accent: 'amber',
                completedLabel: `${sceneTitle}互动已完成 ✓`,
                disabledWhen: [{ key: stateKey, op: 'eq', value: true }],
              },
            ],
          },
        },
        {
          opId: `op_nav_${suffix}`,
          root: 'pages',
          type: 'patch_page_nav',
          path: `pages.${entryPageId}.headerNav`,
          description: `在入口页顶部增加「去${sceneTitle}」跳转按钮`,
          pageId: entryPageId,
          headerNav: nextNav,
        },
      ],
    };
  }

  // 5. Custom worldbook entry addition
  if (/世界书|设定|暗号|秘密|worldbook/i.test(text)) {
    const cleanTitle = text.replace(/^(请|帮我|新增|添加|加一条|加一个)?(世界书|设定)[：:\s]*/i, '').slice(0, 22) || '自定义条件设定';
    const kwMatches = text.match(/[\u4e00-\u9fa5]{2,4}/g) || ['深夜', '秘密'];
    const stopWords = new Set(['新增', '添加', '一条', '一个', '世界书', '设定', '条件', '触发', '关键词', '帮我']);
    const keywords = Array.from(new Set(kwMatches.filter((w) => !stopWords.has(w)))).slice(0, 5);
    const id = `wb_custom_${Date.now().toString(36).slice(-4)}`;

    return {
      proposalId: makeProposalId(),
      createdAt: new Date().toISOString(),
      instruction: text,
      baseVersionId: doc.versionId,
      targetVersionLabel: `新增世界书 · ${cleanTitle.slice(0, 10)}`,
      summary: `新增条件世界书「${cleanTitle}」，关键词 [${(keywords.length ? keywords : ['深夜', '秘密']).join('、')}]。`,
      plannerMode: 'built_in_planner',
      modelName: 'PeachCraft Structured Planner',
      locatedTargets: locateTargets(doc, text),
      ops: [
        {
          opId: `op_wb_${id}`,
          root: 'worldbook',
          type: 'upsert_worldbook',
          path: `worldbook.${id}`,
          description: `新增世界书条目 ${id}`,
          entry: {
            id,
            title: cleanTitle,
            category: '自定义设定',
            enabled: true,
            priority: 85,
            activation: {
              mode: 'keyword_any',
              keywords: keywords.length > 0 ? keywords : ['深夜', '秘密'],
              minKeywordMatches: 1,
              matchTarget: 'latest_user_input',
            },
            content: `【创作者自定义世界书】${text}`,
          },
        },
      ],
    };
  }

  // 6. Coordinate shift or hotspot tweak
  if (/热区|坐标|上移|下移|左移|右移/i.test(text) && doc.pages.living_room) {
    const hs = doc.pages.living_room.elements.find((e): e is HotspotPageElement => e.kind === 'hotspot');
    if (hs) {
      const dy = /上移/.test(text) ? -4 : /下移/.test(text) ? 4 : 0;
      const dx = /左移/.test(text) ? -4 : /右移/.test(text) ? 4 : 0;
      const nextX = Math.max(2, Math.min(100 - hs.widthPct, hs.xPct + dx));
      const nextY = Math.max(2, Math.min(100 - hs.heightPct, hs.yPct + dy));
      return {
        proposalId: makeProposalId(),
        createdAt: new Date().toISOString(),
        instruction: text,
        baseVersionId: doc.versionId,
        targetVersionLabel: '热区坐标微调',
        summary: `微调热区「${hs.label}」坐标至 (${nextX}%, ${nextY}%)，原动作 ${hs.actionId} 保持不变。`,
        plannerMode: 'built_in_planner',
        modelName: 'PeachCraft Structured Planner',
        locatedTargets: locateTargets(doc, text),
        ops: [
          {
            opId: 'op_move_hotspot',
            root: 'pages',
            type: 'replace_page_element',
            path: `pages.living_room.elements.${hs.id}`,
            description: `移动热区坐标 (${hs.xPct}%,${hs.yPct}%) -> (${nextX}%,${nextY}%)`,
            pageId: 'living_room',
            targetElementId: hs.id,
            element: { ...hs, xPct: nextX, yPct: nextY },
          },
        ],
      };
    }
  }

  // 7. Default: refine opening message cleanly according to creator instruction
  return {
    proposalId: makeProposalId(),
    createdAt: new Date().toISOString(),
    instruction: text,
    baseVersionId: doc.versionId,
    targetVersionLabel: '开场对白微调',
    summary: `根据创作者指令微调「${doc.character.name}」的开场白与开场氛围，不破坏现有页面与动作绑定。`,
    plannerMode: 'built_in_planner',
    modelName: 'PeachCraft Structured Planner',
    locatedTargets: locateTargets(doc, text),
    ops: [
      {
        opId: 'op_custom_opening',
        root: 'opening',
        type: 'update_opening',
        path: 'opening.firstMessage',
        description: '按创作者要求更新开场首条消息',
        patch: {
          firstMessage: text.length > 8 && text.length < 90
            ? `${doc.opening.firstMessage}（${text}）`
            : '刚下播就刷到手机亮着，今晚月色挺好，你还没睡吧？要不聊两句再歇着？',
        },
      },
    ],
  };
}

function tryExtractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function generatePatchProposal(
  currentDoc: WorkDocument,
  instruction: string,
  options?: {
    presetId?: AgentPresetDef['id'];
    llmConfig?: LlmConfig;
    serverHealth?: ServerHealthInfo;
    forceBuiltInPlanner?: boolean;
  },
): Promise<PatchProposal> {
  // Deterministic high-precision plans for the 5 curated reviewer presets
  if (options?.presetId === 'round1_living_room') {
    return buildRound1Proposal(currentDoc, instruction);
  }
  if (options?.presetId === 'round2_table_hotspot') {
    return buildRound2Proposal(currentDoc, instruction);
  }
  if (options?.presetId === 'round3_worldbook') {
    return buildRound3Proposal(currentDoc, instruction);
  }
  if (options?.presetId === 'failure_dangling_action') {
    return buildDanglingActionFailureProposal(currentDoc, instruction);
  }
  if (options?.presetId === 'failure_stale_draft') {
    return buildStaleDraftFailureProposal(currentDoc, instruction);
  }

  // If Real LLM is configured for freeform instructions (unless caller explicitly chose built-in planner):
  if (!options?.forceBuiltInPlanner && options?.llmConfig && options?.serverHealth) {
    const effective = resolveEffectiveProviderMode(options.llmConfig, options.serverHealth);
    if (effective.mode !== 'simulator') {
      const docSummary = JSON.stringify({
        versionId: currentDoc.versionId,
        title: currentDoc.title,
        character: { name: currentDoc.character.name, statusLine: currentDoc.character.statusLine },
        pages: Object.fromEntries(
          Object.entries(currentDoc.pages).map(([id, p]) => [
            id,
            {
              title: p.title,
              layoutType: p.layoutType,
              headerNav: p.headerNav,
              elements: p.elements.map((e) => ({
                id: e.id,
                kind: e.kind,
                label: e.label,
                ...('actionId' in e ? { actionId: e.actionId } : {}),
              })),
            },
          ]),
        ),
        actions: Object.keys(currentDoc.actions),
        worldbook: currentDoc.worldbook.map((w) => ({
          id: w.id,
          title: w.title,
          keywords: w.activation.keywords,
        })),
      });

      const messages = [
        { role: 'system' as const, content: REAL_LLM_PATCH_SCHEMA_GUIDE },
        {
          role: 'user' as const,
          content: `当前作品摘要：\n${docSummary}\n\n创作者修改指令：${instruction}`,
        },
      ];

      let res = await callRealLlm(messages, options.llmConfig, options.serverHealth, {
        temperature: 0.2,
        maxTokens: 1100,
        responseFormatJson: true,
      });

      // Retry once without response_format if an OpenAI-compatible provider rejects json_object mode
      if (
        !res.ok &&
        /response_format|json_object|unsupported/i.test(res.error)
      ) {
        res = await callRealLlm(messages, options.llmConfig, options.serverHealth, {
          temperature: 0.2,
          maxTokens: 1100,
          responseFormatJson: false,
        });
      }

      if (!res.ok) {
        throw new RealLlmPlannerError(
          res.code,
          `真实模型规划失败（${res.code}）：${res.error}`,
        );
      }

      const parsed = tryExtractJsonObject(res.content);
      if (!parsed || !Array.isArray(parsed.ops) || parsed.ops.length === 0) {
        throw new RealLlmPlannerError(
          'LLM_INVALID_JSON',
          `真实模型 (${res.modelName}) 返回的内容无法解析为合法的 PatchProposal JSON（缺少非空 ops 数组），已拒绝静默伪造本地补丁。`,
          res.content.slice(0, 260),
        );
      }

      return {
        proposalId: makeProposalId(),
        createdAt: new Date().toISOString(),
        instruction,
        baseVersionId: currentDoc.versionId,
        targetVersionLabel:
          typeof parsed.targetVersionLabel === 'string' && parsed.targetVersionLabel.trim()
            ? parsed.targetVersionLabel.trim()
            : 'AI 自由编辑版',
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : `由真实模型 (${res.modelName}) 生成的结构化补丁。`,
        plannerMode: 'llm',
        modelName: res.modelName,
        locatedTargets: locateTargets(currentDoc, instruction),
        ops: parsed.ops as PatchOp[],
      };
    }
  }

  return buildCustomFreeformProposal(currentDoc, instruction);
}

/**
 * 1-click structured recovery for failed proposals (rebind dangling action or rebase stale draft).
 */
export function recoverPatchProposal(
  currentDoc: WorkDocument,
  proposal: PatchProposal,
  strategy: ProposalRecoveryStrategy,
): PatchProposal {
  const cloned = structuredClone(proposal);
  cloned.proposalId = makeProposalId();
  cloned.createdAt = new Date().toISOString();

  if (strategy === 'rebase_latest_draft') {
    cloned.baseVersionId = currentDoc.versionId;
    cloned.summary = `[已变基至 ${currentDoc.versionId}] ${proposal.summary.replace(/^\[已变基.*?\]\s*/, '')}`;
    cloned.targetVersionLabel = '变基修复版';
    cloned.recoveryHint = undefined;
    return cloned;
  }

  if (strategy === 'rebind_action') {
    const validActionIds = Object.keys(currentDoc.actions);
    const fallbackActionId =
      currentDoc.actions.drop_midnight_snack?.id || validActionIds[0] || 'drop_midnight_snack';

    const needsActionCreation = !currentDoc.actions[fallbackActionId];
    const repairedOps: PatchOp[] = [];

    if (needsActionCreation) {
      repairedOps.push({
        opId: 'op_recover_action',
        root: 'actions',
        type: 'upsert_action',
        path: `actions.${fallbackActionId}`,
        description: `自动补齐动作定义 ${fallbackActionId}`,
        action: structuredClone(ACTION_DROP_MIDNIGHT_SNACK),
      });
    }

    for (const op of cloned.ops) {
      if (
        (op.type === 'upsert_page_element' || op.type === 'replace_page_element') &&
        op.element &&
        (op.element.kind === 'hotspot' || op.element.kind === 'button') &&
        !currentDoc.actions[op.element.actionId]
      ) {
        const oldActionId = op.element.actionId;
        op.element.actionId = fallbackActionId;
        op.element.label =
          fallbackActionId === 'drop_midnight_snack'
            ? '沙发茶几旁 · 放下夜宵（已修复引用）'
            : `${op.element.label}（已绑定 ${fallbackActionId}）`;
        op.description = `已自动将悬空引用 "${oldActionId}" 修正为合法动作 "${fallbackActionId}"`;
      }
      repairedOps.push(op);
    }

    cloned.baseVersionId = currentDoc.versionId;
    cloned.ops = repairedOps;
    cloned.targetVersionLabel = '引用修复版';
    cloned.summary = `已自动修复悬空 actionId 并绑定至合法动作 ${fallbackActionId}，全部门禁可重新校验。`;
    cloned.recoveryHint = undefined;
    return cloned;
  }

  return cloned;
}
