# 创作与试玩记录（《我的合租室友是主播》全流程实测）

本文档记录在 **PeachCraft Studio · Agentic 作品编辑器** 中围绕《我的合租室友是主播》完成的完整创作、三轮 Agent 演进修改、两类异常拦截与一键恢复，以及 390px 手机端沉浸式试玩与当轮上下文核验结果。所有截图均为在 `1440×900` 桌面视口下通过真实 Chromium 端到端操作自动采集（实测 `0` 控制台报错、`0` 页面异常、`0` 破图、`0` 横向溢出）。

- **在线体验地址**：https://zidongliu11-web.github.io/agentic-story-editor/
- **源码与架构说明**：[README.md](./README.md) · [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## 一、初始可玩版本（`v1.0 初始版`：纯私信聊天）

在编辑器中创建《我的合租室友是主播》初始作品 `v1.0`：包含角色设定（深夜直播主播室友「苏晚」）、凌晨 `00:48` 下播后的开场私信、`dm_chat` 页面布局及基础合租世界书。玩家在中间 390px 手机试玩舱内即可直接与苏晚往返对话。

![v1.0 初始版：390px 手机私信试玩界面](./docs/screenshots/01_v1_initial_dm.png)

---

## 二、Round 1 界面修改：新增可交互客厅与私信入口（`v1.0 → v2.0`）

### 1. Agent 定位、结构化补丁 Diff 与四级校验门
在 `v1.0` 状态下向右侧 **Agent 编辑链路** 下达指令（点击 `R1 加客厅按钮` 或输入自然语言）：*「新增一个暖光深夜『合租客厅』场景页，在私信页顶部加上『去客厅看看』入口，并在客厅底部增加『放下夜宵』动作按钮」*。

Agent 自动定位目标路径（`pages.dm_chat.headerNav`、`pages.living_room`、`actions.drop_midnight_snack`），生成 5 条结构化 `PatchOp`，经 **四级原子校验门**（① 乐观锁版本校验、② 白名单边界 `ALLOWED_PATCH_ROOTS`、③ 页面/动作引用完整性、④ Schema 与热区坐标）全绿通过后，由创作者审阅 Diff 并点击 **「批准应用并提交新版本」** 生成不可变版本 `v2.0`。

![Round 1 Agent 编辑：补丁 Diff 与四级校验全绿](./docs/screenshots/02_round1_agent_diff.png)

### 2. `v2.0` 手机端客厅实机试玩（底部按钮布局）
切换至 `v2.0`，私信页顶部已出现金色胶囊入口 **「去客厅看看 →」**；点击后平滑进入独立布局的 `living_room`（`scene_hotspot` + `room_warm_ambient` 暖夜客厅全幅插画），底部操作栏呈现按钮 **`放下夜宵`**（明确绑定 `actionId: drop_midnight_snack`），同时配套 `调暗暖灯`（`dim_lamp`）与 `听门缝动静`（`peek_door`）。

![v2.0 客厅按钮版：独立客厅布局与底部放下夜宵按钮](./docs/screenshots/03_v2_living_room_button.png)

---

## 三、Round 2 局部调整：按钮迁移至茶几热区并复用既有动作（`v2.0 → v2.1`）

首次试玩后，继续让 AI 助手对客厅页面做 **局部微调**：*「把『放下夜宵』从底部按钮迁移为原木茶几表面的交互热区（`30%, 68%, 38×16%`），严格复用已有动作 `actionId: drop_midnight_snack`」*。

提交 `v2.1` 后可以看到：
- 左侧资产树中 `actions` 动作库仍保持 3 个既有动作未被重写，`drop_midnight_snack` 零损复用；
- 手机端客厅底部按钮已移除，原木茶几表面出现呼吸高亮的交互热区（另有房门缝、落地灯热区）；
- 点击茶几热区触发 `drop_midnight_snack` 后，茶几中央立刻渲染出 **海盐焦糖布丁 & 冒热气鲜牛奶** 桌面道具，顶部弹出反馈条（*「已把热腾腾的夜宵放上客厅茶几，苏晚好感度 +8 · [回私信]」*），底部实时 `RuntimeState` 沙箱同步刷新为 `夜宵: 已放客厅茶几 ✨`、`情绪: 被暖到了`、`好感 60`、`场景事件: 1`。

![v2.1 茶几热区版：复用 actionId 放下夜宵并展示桌面道具与状态回流](./docs/screenshots/04_v21_living_room_hotspot_placed.png)

---

## 四、异常修改拦截与安全恢复演练（`DANGLING_ACTION_REF` & `STALE_BASE_VERSION`）

为验证 Agent 编辑链路的安全性与容错恢复能力，系统内置两类可一键复现的异常演练（均经自动化单测与真实浏览器实测通过）：

1. **悬空动作引用拦截（`失败① 悬空动作`）**：
   - 指令故意在客厅新增热区「抚摸幽灵橘猫」并绑定不存在的 `actionId: "pet_phantom_cat"`；
   - 四级校验门中的 **③ 页面/动作引用完整性** 立刻标红拦截，输出精确字段路径 `pages.living_room.elements.el_hs_phantom_cat.actionId` 及修复建议；
   - **「批准应用并提交新版本」按钮自动禁用**，顶部徽章明确提示 **`🛡️ 当前 v3.0 零污染仍可玩`**，此前可玩版本完全不受影响；
   - 创作者点击 **「一键修复为已有动作并复检」** 或 **「放弃补丁」** 即可立刻恢复绿灯状态。

![异常拦截与恢复：DANGLING_ACTION_REF 精确阻断脏提交并保护现有版本](./docs/screenshots/05_failure_and_recovery.png)

2. **草稿版本漂移拦截（`失败② 草稿冲突`）**：
   - 模拟将基于旧版本 `v1.0` 生成的补丁提交至当前 `v3.0` 草稿，触发乐观锁门禁 **`STALE_BASE_VERSION`**（实测 `STALE_CONFLICT_VERIFIED: True`）；
   - 点击 **「基于最新草稿 (v3.0) 重新生成补丁」** 即可自动同步 `baseVersionId` 完成恢复（实测 `STALE_RECOVERY_CLICKED: True`）。

---

## 五、Round 3 世界书修改与命中 / 未命中上下文核验（`v3.0 最终版`）

在界面修改后的 `v2.1` 基础上，让 AI 助手新增独立世界书条目 **`wb_after_stream_secret`（「凌晨下播后的真实人格与海盐热牛奶偏好」，优先级 `P100`）**，定义触发条件为命中关键词 `["夜宵", "宵夜", "下播", "海盐", "布丁", "热牛奶", "茶几", "偷偷"]`（`minKeywordMatches: 1`）。

在最终版 `v3.0` 上完整跑通 **「私信 → 进客厅点击茶几热区放下夜宵 → 返回原私信继续对话」**，并分别使用命中与未命中话术对比右侧 **当轮上下文检视器（Context Inspector）**：

### 1. 场景回流 + 世界书命中（`HIT`）实测
- 返回私信后，聊天流内自动插入暖金场景动态卡（*「你轻手轻脚走进暖黄灯光的客厅，把刚温好的海盐焦糖布丁和一杯冒着热气的鲜牛奶摆在原木茶几正中央…」*），苏晚状态栏实时更新为 *「闻到客厅热牛奶香了」*；
- 发送命中测试话术：**「刚下播吧？茶几上给你放了海盐热牛奶和布丁夜宵，趁热吃呀」**；
- 右侧 **当轮上下文检视器** 完整展示：
  - 本轮注入的 `RuntimeState` 快照：`snackPlaced=true`、`snackLocation=living_room_table`、`suwanMood=touched`、`affection=60`、`sceneEventsCount=1`；
  - 世界书判决明细：**`✅ HIT · 凌晨下播后的真实人格与海盐热牛奶偏好 (P100)`**（高亮全部 6 个命中词 `夜宵/下播/海盐/布丁/热牛奶/茶几`，完整列出注入 System Prompt 的正文），同时对照条目 `合租公寓日常约定与生活细节 (P60)` 明确标为 **`⬜ MISS`**；
  - 角色回复自然呼应了茶几夜宵与「平时直播间人设自律、下播偷偷嘴馋海盐布丁」的隐藏设定。

![v3.0 世界书命中实测：场景动态回流与 Context Inspector HIT 审计](./docs/screenshots/06_v3_worldbook_hit_context.png)

### 2. 世界书未命中对照（`MISS`）实测
- 在同一会话中继续发送未命中对照话术：**「今晚直播最后那把游戏赢了吗？明天上午天气不错你几点起床？」**；
- 右侧 **当轮上下文检视器** 切换至第 `#2` 轮审计：
  - 世界书判决区显示 **`HIT 0 / MISS 2`**，两条世界书条目均给出精确跳过理由（*「本轮输入未命中任意触发关键词，已跳过」*），确认未进入当轮模型上下文；
  - 对话仍保持承接了上一轮历史与 `snackPlaced=true` 运行态，同时支持展开 **「查看组装后的 System Prompt」** 与 **「原始 OpenAI `messages[]` Payload（6 条）· 复制 JSON」** 进行逐字节复核。

![v3.0 世界书未命中对照：Context Inspector MISS 判决与原始 OpenAI messages JSON](./docs/screenshots/07_v3_worldbook_miss_context.png)

---

## 六、真实大模型验证方式与自动化测试回执

1. **真实模型直连验证**：
   - 本地运行 `cp .env.example .env` 填入 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` 后执行 `npm run dev`（或在任意部署页右上角点击 **「模型配置」** 填入 OpenAI / DeepSeek / OpenRouter / SiliconFlow 兼容 Key 并点击 **「一键 Ping 测试」**），即可切换为 **`真实模型`** 模式直跑「私信 → 客厅操作 → 回私信继续对话」与真实 LLM Agent 补丁规划；当轮检视器顶栏徽章会明确标注当前为 `真实模型` 还是 `本地确定性模拟器`，并展示完全一致的真实 `messages[]` 请求载荷。
2. **自动化测试与浏览器验收回执**：
   - `npm run typecheck`（`tsc --noEmit`）：**0 errors**
   - `npm test`（`vitest run`）：**3 个测试文件、19/19 全部通过**（覆盖 3 轮演进与 `actionId` 复用、4 级门禁与畸形 LLM 补丁 fuzzing、`私信→客厅→HIT/MISS` 全链路、以及 `server/index.mjs` Key 防外泄/12 组 SSRF/CORS/504 超时安全测试）
   - `npm run build`（`vite build`）：**exit 0**
   - Chromium 1440×900 端到端实测：**`CONSOLE_ERRORS: []`、`PAGE_ERRORS: []`、`broken images: []`、`overflowX: False`**。
