# 系统架构说明｜Agentic 作品编辑器（《我的合租室友是主播》）

本文档定义「作品编辑器 — AI Agent 编辑链路 — 玩家运行时」三端解耦架构、核心数据模型、修改安全边界、版本演进与上下文校验机制，以及场景扩展指南。所有文件路径、类型定义与函数名均与当前源码实现 1:1 对齐。

---

## 1. 总体架构与三端数据边界

系统采用**单向数据流与三域严格隔离**架构，确保 AI 编辑不会污染正在游玩的会话，且任意已提交版本（`v1.0` / `v2.0` / `v2.1` / `v3.0` 及后续修订版）均可随时回溯试玩或继续二次编辑。

| 职责域 | 管理模块 | 拥有的数据资产 | 读/写权限边界 |
| :--- | :--- | :--- | :--- |
| **作品定义与版本管理** | **作品编辑器 (`WorkExplorer` / `TopBar`)** | `WorkProject`、`activeDraft: WorkDocument`、`versions: WorkVersionRecord[]`（含角色、开场、页面、交互元素、动作、世界书） | 创作者可读写 `activeDraft`；每次通过校验的修改提交为不可变 `WorkVersionRecord`；**不存储**任何玩家聊天记录或游玩状态。 |
| **结构化提案与校验** | **AI 编辑链路 (`src/engine/agentOrchestrator.ts` / `validator.ts` / `patchEngine.ts`)** | 临时 `PatchProposal`（`locatedTargets: TargetLocation[]`、`ops: PatchOp[]`、`ValidationResult`） | **只读**当前 `activeDraft`（并绑定 `baseVersionId`）；仅能生成受限于白名单根路径的 `PatchOp[]`；**禁止**直接修改作品或触碰 `RuntimeSession`。 |
| **会话历史与游玩状态** | **玩家运行时 (`src/engine/runtimeEngine.ts` / `worldbookMatcher.ts`)** | `RuntimeSession`（`sessionId`、`boundVersionId`、`currentPageId`、`state: RuntimeState`、`messages: ConversationMessage[]`、`audits: TurnContextAudit[]`） | **只读**绑定的目标 `WorkDocument` 版本快照；在本地安全沙箱中独立维护玩家变量与对话历史，并向模型网关组装 OpenAI `messages[]`。 |

### 一次 AI 修改进入试玩端的完整链路（时序图）

```mermaid
sequenceDiagram
    autonumber
    actor Creator as 创作者 / 评审者
    participant Studio as 作品编辑器 (WorkDocument vN)
    participant Orchestrator as Agent Orchestrator & TargetLocator
    participant Validator as 四级校验门禁 (src/engine/validator.ts)
    participant Versions as 不可变版本库 (vN+1)
    participant Runtime as 玩家运行时 (src/engine/runtimeEngine.ts)
    participant Gateway as 模型网关 (server/index.mjs)

    Creator->>Studio: 输入指令 + 当前草稿 (baseVersionId = vN)
    Studio->>Orchestrator: 传入 WorkDocument 与指令 (generatePatchProposal)
    Orchestrator-->>Studio: 返回 TargetLocation[] + PatchOp[] + Diff 预览
    Studio->>Validator: validatePatchProposal(activeDraft, proposal)
    alt 校验失败（悬空 actionId / 越界写入 / baseVersionId 过期 / 坐标或 Schema 非法）
        Validator-->>Creator: 返回精确字段级诊断与一键恢复按钮（原版本 vN 零污染且保持可玩）
    else 校验通过
        Validator-->>Creator: 展示 Diff 预览与 4 门禁绿灯，等待创作者确认
        Creator->>Studio: 点击「批准应用并提交新版本」
        Studio->>Versions: applyPatchProposal() 原子提交不可变快照 vN+1
        Creator->>Runtime: 切换试玩版本至 vN+1（旧版本仍可随时切换）
        Runtime->>Runtime: executeSceneAction() 更新 RuntimeState 与 scene_event
        Runtime->>Gateway: buildTurnContext() 组装 TurnContextAudit.openaiMessagesPayload
        Gateway-->>Runtime: 返回角色回复 + 更新右侧当轮上下文检视器
    end
```

---

## 2. 核心数据模型（TypeScript 契约）

所有域类型收敛于 `src/types/schema.ts`，保证编辑器、Agent 校验器与运行时共享同一份严格契约：

```ts
export type PageLayoutType = 'dm_chat' | 'scene_hotspot';

export interface WorkDocument {
  schemaVersion: '1.0';
  workId: string;
  versionId: string;            // 如 "v1.0" | "v2.0" | "v2.1" | "v3.0" | "v3.1"
  versionLabel: string;
  title: string;                // 《我的合租室友是主播》
  subtitle?: string;
  character: CharacterProfile;  // 苏晚人设、头像 ./assets/roommate_avatar.jpg、System Persona
  opening: OpeningConfig;       // entryPageId ("dm_chat"), initialState, introNarration, firstMessage
  pages: Record<string, PageNode>;
  actions: Record<string, ActionDef>; // 行为定义库：与页面 UI 元素完全解耦
  worldbook: WorldbookEntry[];
}

export interface PageNode {
  id: string;                   // "dm_chat" | "living_room" | ...
  title: string;
  layoutType: PageLayoutType;
  themeVariant: 'chat_dark_glass' | 'room_warm_ambient';
  backgroundUrl?: string;       // 客厅底图 ./assets/living_room_scene.jpg
  ambientText?: string;
  headerNav?: PageNavTrigger[]; // 跨页入口（如 "去客厅看看" / "返回私信"）
  elements: PageElement[];      // button | hotspot | header_entry | prop_indicator
}

export type PageElement =
  | {
      id: string;
      kind: 'button';
      label: string;
      actionId: string;         // 仅引用 ActionDef.id，不内嵌状态逻辑
      variant?: 'primary' | 'secondary';
      icon?: string;
      completedLabel?: string;
      visibleWhen?: StatePredicate[];
      disabledWhen?: StatePredicate[];
    }
  | {
      id: string;
      kind: 'hotspot';
      label: string;
      hint?: string;
      actionId: string;         // Round 2 (v2.1) 复用 "drop_midnight_snack"
      xPct: number; yPct: number; widthPct: number; heightPct: number;
      accent?: 'amber' | 'violet' | 'cyan';
      completedLabel?: string;
      visibleWhen?: StatePredicate[];
      disabledWhen?: StatePredicate[];
      visualPropWhen?: {
        predicate: StatePredicate;
        propType: 'midnight_snack_box' | 'warm_lamp' | 'door_listen' | 'custom_badge';
        caption: string;
      };
    }
  | { id: string; kind: 'header_entry'; label: string; targetPageId: string; placement?: 'header' | 'dock' }
  | { id: string; kind: 'prop_indicator'; label: string; stateKey: string; valueLabels: Record<string, string> };

export interface ActionDef {
  id: string;                   // 如 "drop_midnight_snack"
  label: string;
  description: string;
  preconditions?: StatePredicate[];
  stateMutations: Array<{ key: string; op: 'set' | 'inc' | 'toggle'; value?: string | number | boolean }>;
  eventMessage: { summary: string; detailTemplate: string }; // 写入会话历史的场景事件
  feedback: { toastText: string; badgeText?: string; navigateToPageId?: string };
}

export interface WorldbookEntry {
  id: string;
  title: string;
  category?: string;
  enabled: boolean;
  priority: number;
  activation: {
    mode: 'keyword_any' | 'keyword_and_state' | 'always';
    keywords: string[];
    minKeywordMatches: number;
    matchTarget: 'latest_user_input' | 'latest_user_and_events';
    statePredicates?: StatePredicate[];
    pageScope?: string[];
  };
  content: string;
}
```

### 页面与动作解耦如何支撑 Round 1 → Round 2 局部微调

* **Round 1 (`v1.0 → v2.0`)**：Agent 新增 `pages.living_room`（`scene_hotspot`）与 `actions.drop_midnight_snack`（及 `dim_lamp`、`peek_door`），在客厅 `elements` 中放置 `id: "el_btn_drop_snack", kind: "button"` 绑定 `actionId: "drop_midnight_snack"`，并在 `pages.dm_chat.headerNav` 添加跳转 `living_room` 的入口。
* **Round 2 (`v2.0 → v2.1`)**：Agent 通过 `locateTargets()`（`src/engine/patchEngine.ts`）定位 `pages.living_room.elements.el_btn_drop_snack` 与 `actions.drop_midnight_snack`，生成 `replace_page_element` 补丁，将其替换为坐标落于原木茶几区域的 `id: "el_hs_table_snack", kind: "hotspot"`（`xPct: 30, yPct: 68, widthPct: 38, heightPct: 16`），**保持 `actionId: "drop_midnight_snack"` 与 `ActionDef` 零改动**。由于 `RuntimeSession.state` 与 `ActionDef` 均按 `actionId` 和状态键驱动，前端 UI 迁移后完整试玩链路直接复用、零回归。

---

## 3. Agent 编辑范围、校验门禁与错误恢复

1. **严格白名单范围 (`ALLOWED_PATCH_ROOTS`)**：Agent 仅允许输出受限指令集 `PatchOp`（`upsert_page`、`patch_page_nav`、`upsert_page_element`、`replace_page_element`、`remove_page_element`、`upsert_action`、`upsert_worldbook`、`remove_worldbook`、`update_character`、`update_opening`），对应根路径仅限 `character | opening | pages | actions | worldbook`；任何试图写入 `runtimeSession`、`versions` 或非结构化 `raw_set` 的操作都会被直接拒绝。
2. **四级校验门禁 (`src/engine/validator.ts`)**：
   * **① 乐观锁校验 (`STALE_BASE_VERSION`)**：强制检查 `proposal.baseVersionId === activeDraft.versionId`。若创作者在此期间切换或提交了新版本，则拒绝应用并提示「基于最新草稿重新生成补丁」或「放弃补丁」。
   * **② 白名单修改边界 (`DISALLOWED_ROOT`)**：逐条核验每条 `PatchOp` 的 `root` 与 `path` 前缀位于 `ALLOWED_PATCH_ROOTS` 内。
   * **③ 引用完整性校验 (`DANGLING_ACTION_REF` / `DANGLING_PAGE_REF`)**：通过干跑（dry-run）模拟补丁落盘后的文档，验证所有 `button` / `hotspot` 的 `actionId` 均存在于目标 `actions`，所有 `headerNav` / `header_entry` / `opening.entryPageId` / `feedback.navigateToPageId` 的目标页面均存在于目标 `pages`。内置异常演示 `pet_phantom_cat` 即在此层被精确拦截并给出修复方案。
   * **④ Schema 与坐标校验 (`SCHEMA_INVALID` / `INVALID_COORDS`)**：严格校验所有 `PageElement.kind` 必须属于合法 4 枚举（防止模型伪造未知 `kind` 绕过引用校验）、`hotspot` 坐标满足 `0 <= xPct, yPct <= 100` 且 `xPct + widthPct <= 100` / `yPct + heightPct <= 100`，以及 `WorldbookEntry.activation`、`ActionDef`、`opening.initialState` 等完整结构。
   * **原子提交与零污染回滚 (`src/engine/patchEngine.ts`)**：校验失败时 `activeDraft` 与 `versions` 零写入；已发布的 `v1.0 / v2.0 / v2.1 / v3.0` 仍可立即切换试玩。真实模型规划失败或输出非法 JSON 时前端显式暴露错误诊断与「重试 / 改用内置规划器」选项，绝不静默伪造补丁。

---

## 4. 玩家运行时、状态传递与上下文验证

一次完整的 **「私信 → 客厅操作 → 回到私信继续对话」** 状态流转：
1. **私信阶段 (`dm_chat`)**：玩家与苏晚聊天，消息写入 `RuntimeSession.messages`（`role: "user" | "assistant"`）。
2. **客厅操作 (`living_room`)**：玩家点击底部按钮（`v2.0`）或茶几热区（`v2.1` / `v3.0`）触发 `drop_midnight_snack`。`executeSceneAction()`（`src/engine/runtimeEngine.ts`）纯函数更新 `RuntimeSession.state`（`snackPlaced: true`, `snackLocation: "living_room_table"`, `suwanMood: "touched"`, `affection: +8`），同时向 `messages` 追加一条 `role: "scene_event"` 结构化场景事件记录，并在客厅茶几渲染夜宵 SVG 道具。
3. **返回私信并调用模型**：玩家返回 `dm_chat` 发送下一句话。`buildTurnContext()`（`src/engine/runtimeEngine.ts`）联合 `evaluateWorldbook()`（`src/engine/worldbookMatcher.ts`）编译 `TurnContextAudit`：
   * 评估每条 `WorldbookEntry`（记录 `hit: boolean`、`matchedKeywords`、`stateCheckPassed` 与确定性中文原因）；
   * 将当前 `RuntimeState` 快照、仅命中世界书的 `content` 与近轮对话（含 `[场景事件记录·living_room]`）拼装进标准 OpenAI `messages[]`；
   * 返回角色回复（并在异步写回时校验 `sessionId` 防止重置/切换竞态），在右侧 **「当轮上下文检视器 (`CopilotRail.tsx`)」** 中公开 `systemPrompt`、`matchedWorldbookIds` / `skippedWorldbookIds`、`runtimeStateSnapshot` 与可复制的完整原始 JSON Payload。

### 模型网关双模策略与安全边界 (`server/index.mjs` + `src/engine/llmClient.ts`)
* **真实模型模式**：本地 `npm run dev` 由零依赖 `server/index.mjs`（`GET /api/health`、`POST /api/llm/chat`）转发 OpenAI 兼容接口。网关强制实施 4 项安全控制：① 仅限本地开发来源或显式 `CORS_ALLOW_ORIGIN` 白名单（禁止 `*` 暴露服务端 Key）；② 未传入 `byok.apiKey` 时禁止覆盖 `byok.baseUrl`（彻底阻断 `.env` 密钥外泄）；③ 客户端 BYOK URL 强制 `https://` 且拦截内网/回环/云元数据网段（SSRF 防护）；④ 前后端双端配置 `AbortController` 请求超时（30s）。静态部署时支持前端 BYOK 直连。
* **本地确定性模拟器模式**：未配置 API Key 时明确标识为「本地确定性模拟器」，仍执行完全一致的 `evaluateWorldbook()` 与 `buildTurnContext()` 管线，并公开完全一致的 `TurnContextAudit` Payload。

---

## 5. 两个关键设计取舍（Design Trade-offs）

1. **取舍一：受限结构化 `PatchOp[]` + `actionId` 动作解耦 vs. AI 整份覆写 JSON 或生成前端代码**
   * **选择**：Agent 只能提议原子化的 `PatchOp[]`，页面组件通过 `actionId` 引用独立动作表。
   * **收益**：彻底消除跨界污染（`RuntimeSession` 物理不可达），使静态引用校验（捕获 `pet_phantom_cat`）、局部 UI 迁移复用（`v2.0 → v2.1` 按钮改热区零损）和可读 Diff 审阅成为确定性能力。
   * **代价**：新增全新渲染范式（如弹幕流）需开发者在前端注册新布局组件，不能靠 AI 运行时任意注入 JSX；通过开放标准布局类型可良好覆盖绝大多数互动叙事场景。
2. **取舍二：不可变版本快照 + 乐观锁 (`baseVersionId`) 隔离创作与游玩，且世界书采用「当轮用户输入 + 实时状态」联合匹配**
   * **选择**：每次确认补丁均生成新快照，且世界书关键词默认匹配 `latest_user_input` 并联合校验 `statePredicates`，而非扫描整段历史消息或原地热改唯一 JSON。
   * **收益**：既保证创作者改坏草稿或发生并发冲突时 `v1.0/v2.0/v2.1` 仍可稳定试玩；也避免同一会话中一旦出现过一次关键词就在后续所有轮次“永久误命中”，从而能清晰演示同一会话内 **HIT 输入 vs. MISS 输入** 的精确门控差异。
   * **代价**：需要多维护一层 `versions[]` 快照与 `boundVersionId` 状态绑定逻辑，体积轻微增加（单作品 JSON 仅数十 KB，可忽略）。

---

## 6. 扩展指南：如何新增一个场景（以「深夜阳台 `balcony`」或「直播间弹幕墙 `danmaku_stream`」为例）

1. **若复用现有 `scene_hotspot` 布局（新增「深夜阳台 `balcony`」或任意自定义场景页——零代码改动）**：
   * 在 `WorkDocument.pages` 新增 `balcony` 节点（`layoutType: "scene_hotspot"`，配置底图、`elements` 热区与多路 `headerNav` 返回导航）；
   * 在 `WorkDocument.actions` 新增动作（如 `turn_on_fairy_lights` 点亮阳台串灯），配置 `stateMutations` 与 `eventMessage`；
   * 在 `dm_chat.headerNav`（或 `living_room.headerNav`）增加 `targetPageId: "balcony"` 入口；
   * 可选在 `worldbook` 新增命中该场景关键词或状态条件的条目。现有 `src/components/LivingRoomView.tsx` 与 `src/engine/validator.ts` 自动完成校验与多入口渲染。
2. **若新增全新交互布局类型（例如「直播间弹幕墙 `danmaku_stream`」—— 4 处标准扩展点）**：
   * **类型层 (`src/types/schema.ts`)**：`PageLayoutType` 增加 `'danmaku_stream'` 并按需扩展 `PageElement`。
   * **校验层 (`src/engine/validator.ts`)**：在 `VALID_LAYOUT_TYPES` 与元素校验分支增加新布局所需字段校验。
   * **渲染层 (`src/components/DanmakuStreamView.tsx` + `src/components/MobileViewport.tsx`)**：编写新布局组件，复用统一回调 `onTriggerAction(actionId)` 与 `onNavigate(pageId)`，在 `MobileViewport.tsx` 布局路由器中注册即可（与 `DmChatView.tsx` / `LivingRoomView.tsx` 并列）。
   * **上下文层 (`src/engine/runtimeEngine.ts`)**：在 `summarizeRuntimeStateForPrompt()` 中补充新场景状态变量的人类可读摘要即可，世界书评估器与 Agent 校验管线无需改动。
