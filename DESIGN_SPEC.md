# 视觉与交互设计规范｜Agentic 作品编辑器（《我的合租室友是主播》）

本规范与代码实现 1:1 对齐，服务于核心研发、真实浏览器验收 (`browser-acceptance`) 与交叉评审。

---

## 1. 设计目标与空间结构

界面围绕 **「暗色高密度创作者工作台 + 中央 390px 高沉浸手机试玩舱」** 构建，使评审者无需切换窗口即可同时观察「作品数据结构 → AI 修改提案 → 手机端实时渲染 → 当轮模型上下文审计」。

### 三栏桌面布局（≥ 1360px 推荐宽度，1081–1260px 自适应压缩，≤ 1080px 纵向折叠）

| 区域 | 尺寸定位 | 核心职责 | 关键组件 |
| :--- | :--- | :--- | :--- |
| **顶部工作台栏 (`TopBar.tsx`)** | `height: 56px` | 作品管理、版本时间轴切换、模型状态、全局操作 | 作品选择器、`新建作品`、不可变版本切换器（`v1.0` / `v2.0` / `v2.1` / `v3.0` / 新提交版本）、模型连接状态胶囊（真实模型 / 本地模拟器）、`导出/导入 JSON`、`重置默认` |
| **左栏：作品结构与检查器 (`WorkExplorer.tsx`)** | `width: 316px` | 作品数据树浏览与直改（支持重开 `v3.0` 继续编辑） | 4 标签页：`角色开场`、`页面`（含页面元信息与元素坐标直改）、`动作`（含页面反向引用徽章）、`世界书`（含优先级 `priority` / 触发模式 `mode` / 状态条件编辑）+ `交给 AI 改` 快捷入口 |
| **中栏：390px 手机试玩舱 (`MobileViewport.tsx`)** | `flex: 1` 居中容器，内部视口严格 `width: 390px; height: 742px`（屏高 ≤ 920px 响应式缩放保持首屏完整可见） | 还原真实移动端的沉浸游玩体验 | iOS 风格状态栏（`00:48` / 5G / 电量）、页面布局路由器（`DmChatView.tsx` / `LivingRoomView.tsx`）、悬浮 Toast、底部实时 **RuntimeState HUD** 与 `重置试玩会话` |
| **右栏：AI 助手 & 上下文审计 (`CopilotRail.tsx`)** | `width: 440px` | 双 Tab 展示 Agent 编辑链路与 LLM 上下文黑盒透明化 | Tab 1: **Agent 编辑链路**（4 步管线、5 个快捷演示预设、自然语言指令、Target Locator、Diff 预览与四级校验/一键恢复卡片、版本历史）<br>Tab 2: **当轮上下文检视器**（世界书 HIT/MISS 矩阵、状态快照、System Prompt 与原始 `messages[]` JSON） |

---

## 2. Design Tokens 规范（`src/styles/tokens.css`）

所有颜色、间距、圆角与字号均通过 CSS 变量引用：

```css
:root {
  /* 工作台暗色表面层级 */
  --studio-bg: #090c12;
  --studio-surface: #101520;
  --studio-panel: #161c2a;
  --studio-panel-elevated: #1c2436;
  --studio-panel-hover: #212b40;
  --studio-border: rgba(148, 163, 184, 0.15);
  --studio-border-strong: rgba(148, 163, 184, 0.30);

  /* 文本对比度（满足 WCAG AA+） */
  --text-primary: #f1f5f9;
  --text-secondary: #9aa8bd;
  --text-muted: #68778f;

  /* 语义与强调色 */
  --accent-primary: #8b6cff;      /* AI Agent / 编辑选中 */
  --accent-primary-soft: rgba(139, 108, 255, 0.16);
  --status-pass: #10b981;         /* 校验通过 / 世界书 HIT / 真实模型在线 */
  --status-pass-soft: rgba(16, 185, 129, 0.14);
  --status-warn: #f59e0b;         /* 本地模拟器 / 版本冲突警告 */
  --status-warn-soft: rgba(245, 158, 11, 0.14);
  --status-error: #ef4444;        /* 悬空引用 / 校验拦截 */
  --status-error-soft: rgba(239, 68, 68, 0.14);

  /* 手机端 DM 私信主题（深夜微醺冷靛蓝玻璃态） */
  --dm-bg: #0c101c;
  --dm-header-bg: rgba(17, 21, 36, 0.86);
  --dm-bubble-npc: rgba(30, 38, 60, 0.92);
  --dm-bubble-user: linear-gradient(135deg, #ff7a59 0%, #e85577 100%);
  --dm-event-bg: rgba(251, 191, 36, 0.11);
  --dm-event-border: rgba(251, 191, 36, 0.35);

  /* 手机端客厅主题（深夜台灯暖木色氛围） */
  --room-bg: #16100c;
  --room-glass: rgba(24, 17, 13, 0.78);
  --room-amber: #fbbf24;
  --room-hotspot-ring: rgba(251, 191, 36, 0.9);
}
```

* **数字与指标排版**：版本号、坐标 (`xPct/yPct`)、耗时 (`latencyMs`) 与时间戳统一应用 `font-variant-numeric: tabular-nums`。

---

## 3. 390px 手机端双页面视觉与沉浸细节

### 页面 A：`dm_chat`（`src/components/DmChatView.tsx`）
1. **顶部毛玻璃栏**：左侧显示角色圆角头像（`./assets/roommate_avatar.jpg`）+ 绿色在线点 + 角色标签（动态读取 `character.roleTag`）+ 状态副标题（随 `RuntimeState` 动态切换，如 `刚刚下播 · 00:48` → `闻到客厅热牛奶香了 · 00:52`）；**`v2.0+` 右侧渲染醒目发光胶囊 `去客厅看看 →`**（`v1.0` 中不显示）。
2. **消息时间线**：
   * NPC 气泡靠左带小头像与 `查看本轮上下文` 快捷审计链接；玩家气泡靠右，暖珊瑚渐变背景；
   * 玩家在客厅执行 `drop_midnight_snack` 后返回私信，时间线中央出现**结构化场景动态卡片**（`✨ 场景动态 · 茶几已有夜宵`），让跨页面状态回流一目了然；
   * 模型生成期间显示三点呼吸动画（动态读取角色名 `${character.name}正在输入…`）。
3. **测试与快捷输入栏**：输入框上方提供一键对照测试胶囊（`🎯 世界书命中测试：海盐夜宵` 与 `⚪ 未命中对照：聊游戏/明天`），同时支持自由输入文本按 `Enter` 发送。

### 页面 B：`living_room`（`src/components/LivingRoomView.tsx`）
1. **差异化视觉氛围**：使用全幅深夜暖光客厅场景图（`./assets/living_room_scene.jpg`）铺底（响应 `lampDimmed` 实时调节灯光滤镜），顶部叠加磨砂胶囊导航栏（支持渲染全部 `page.headerNav` 跨页入口 + 状态徽章 `茶几状态：空着 / 已有夜宵 ✨`）。
2. **Round 1 (`v2.0`) vs. Round 2 (`v2.1` / `v3.0`) 交互演进可视化**：
   * **`v2.0`**：底部磨砂操作坞渲染主按钮 **`放下夜宵`**（`id: "el_btn_drop_snack", kind: "button", actionId: "drop_midnight_snack"`）以及次要环境动作按钮 `调暗暖灯` / `听门缝动静`。
   * **`v2.1` & `v3.0`**：底部按钮移除；原木茶几表面（校准坐标 `xPct: 30, yPct: 68, widthPct: 38, heightPct: 16`）浮现**呼吸光环交互热区 `客厅茶几 · 放下夜宵`**（`id: "el_hs_table_snack", kind: "hotspot", actionId: "drop_midnight_snack"`），同时在半掩房门与落地灯处提供环境互动热区。
3. **动作执行即时反馈**：
   * 点击按钮或茶几热区触发 `drop_midnight_snack` 后，茶几桌面即刻渲染**定制 SVG 夜宵托盘**（海盐焦糖布丁罐 + 冒着动画热气的陶瓷鲜奶杯 + 便签条），顶部状态秒变为 `已有夜宵 ✨`，弹出带 `回私信` 快捷按钮的 Toast 提示。

---

## 4. 预置演进版本与世界书测试设计（`src/data/seedWork.ts`）

| 版本 ID | 里程碑定位 | 页面 / 动作 / 世界书变化 | 评审验证要点 |
| :--- | :--- | :--- | :--- |
| **`v1.0`** | 初始版 | 仅 `dm_chat` 页面，开场为苏晚 `00:48` 刚下播打招呼；仅含基础日常世界书 `wb_shared_flat_rules` | 玩家可直接私信多轮对话 |
| **`v2.0`** | 界面修改版（Round 1） | 新增 `living_room` (`scene_hotspot`)、`dm_chat -> living_room` 导航、动作 `drop_midnight_snack` 及底部 `button` (`el_btn_drop_snack`) | 私信 → 去客厅 → 点底部按钮放下夜宵 → 回私信看到动态卡并继续对话 |
| **`v2.1`** | 局部微调版（Round 2） | 移除底部按钮，替换为茶几 `hotspot` (`el_hs_table_snack`, `30%, 68%, 38×16%`) + 桌面夜宵道具，**完全复用 `drop_midnight_snack`** | 同等动作流程跑通且动作库定义零改动 |
| **`v3.0`** | 最终版（Round 3） | 新增世界书 `wb_after_stream_secret`：「凌晨下播后的真实人格与海盐热牛奶偏好」，关键词 `["夜宵", "宵夜", "下播", "海盐", "布丁", "热牛奶", "茶几", "偷偷"]` | **HIT**：`"刚下播吧？茶几上给你放了海盐热牛奶和布丁夜宵，趁热吃呀"`（命中入模）<br>**MISS**：`"今晚直播最后那把游戏赢了吗？明天上午天气不错你几点起床？"`（未命中，检视器显示跳过原因） |

---

## 5. 美术素材清单（已就位：`public/assets/`）

1. **`public/assets/roommate_avatar.jpg`（1024×1024 1:1 头像）**：深夜暖光室内插画风格，23 岁合租室友主播「苏晚」，微卷深棕发、米白针织衫、颈挂白色头戴耳机、柔和笑意。
2. **`public/assets/living_room_scene.jpg`（768×1376 竖屏场景底图）**：凌晨合租公寓客厅，左侧虚掩房门透出紫粉直播余光，右侧暖色落地灯与米色沙发，前景中下方原木茶几桌面已校准与热区 `xPct: 30, yPct: 68, widthPct: 38, heightPct: 16` 精准对齐。

---

## 6. 强制 UI 状态矩阵与验收标准

* **Loading 态**：等待生成提案或模型回复时，Agent 面板显示结构化步骤状态，手机端展示 `${character.name}正在输入…` 呼吸动画并禁用重复提交。
* **Empty 态**：新建空白作品时，动作库、世界书与上下文检视器均给出清晰中文引导与下一步快捷按钮。
* **Error 态（两类强制演示 + 真实模型/网关报错）**：
  * 校验错误卡片（红色左边框 + 错误码胶囊如 `DANGLING_ACTION_REF` + 精确路径 + 一键修复按钮 + `🛡️ 当前版本零污染仍可玩` 保障徽章）；
  * 真实模型规划或对话失败时明确显示错误码、诊断信息与「重试 / 改用内置规划器或本地模拟器」双按钮，绝不静默伪造或白屏。
* **Stale 冲突态 (`STALE_BASE_VERSION`)**：琥珀警示卡片展示 `proposal.baseVersionId` 与当前 `activeDraft.versionId` 冲突，提供「基于最新草稿重新生成补丁」与「放弃补丁」双按钮。

### 交付验收门槛
1. **Vitest 自动化测试全绿**：覆盖 `validator` / `patchEngine`（Round 1/2/3、4 门禁、畸形 LLM Op 防护）、`runtimeEngine` / `worldbookMatcher`（全流程与多模式匹配）、`server/index.mjs`（健康检查、校验、SSRF/CORS/密钥防泄露与超时）。
2. **Build & TypeCheck 全绿**：`npm run typecheck` 与 `npm run build` 零报错。
3. **Real-Browser 端到端实测 (`browser-acceptance`)**：1440×900 与 1280×800 桌面视口下三栏及 390px 手机试玩舱完整可见、控制台零报错、核心创作/试玩/审计链路全部闭环。
