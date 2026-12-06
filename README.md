# PeachCraft Studio · Agentic 互动作品编辑器（《我的合租室友是主播》）

面向全栈架构实作评估打造的 **Agentic 互动叙事作品编辑器与玩家试玩一体化工作台**。采用 **「作品定义与不可变版本库 — 受限结构化 AI Agent 编辑链路 — 独立玩家运行时」** 三域严格解耦架构，将创作、局部微调、安全门禁与移动端沉浸式试玩闭环呈现在同一视图中。

> - **在线体验地址**：https://zidongliu11-web.github.io/agentic-story-editor/
> - **系统架构与边界说明**：[ARCHITECTURE.md](./ARCHITECTURE.md) · [DESIGN_SPEC.md](./DESIGN_SPEC.md)
> - **创作与试玩实测记录（含 7 张全流程截图）**：[PLAYTEST_RECORD.md](./PLAYTEST_RECORD.md)

---

## 核心特性一览

1. **高沉浸 390px 移动端试玩舱**：
   - **`dm_chat`（深夜冷靛蓝玻璃态私信）**：定制主播室友「苏晚」插画头像、动态在线状态（随客厅交互实时变化）、场景动态回流卡片、呼吸打字动效与一键世界书 HIT/MISS 测试胶囊。
   - **`living_room`（凌晨暖光实景客厅）**：全幅暖光客厅插画、可调节落地灯暖光滤镜、`v2.0` 底部按钮栏 vs `v2.1/v3.0` 原木茶几交互热区，以及放置后即刻呈现的 **海盐焦糖布丁 & 冒热气鲜牛奶** 定制 SVG 桌面道具。
2. **受限结构化 Agentic 编辑管线（4 级安全门禁）**：
   - 白名单根路径（`ALLOWED_PATCH_ROOTS = character | opening | pages | actions | worldbook`），物理隔离 `runtimeSession` 与历史版本。
   - 四级门禁：`STALE_BASE_VERSION`（乐观锁版本冲突）、`DISALLOWED_ROOT`（越界写入拦截）、`DANGLING_ACTION_REF / DANGLING_PAGE_REF`（悬空引用拦截）、`SCHEMA_INVALID / INVALID_COORDS`（坐标与结构校验）。
   - 失败时零污染落盘，并附带 **一键恢复**（`一键修复为已有动作` / `基于最新草稿重新生成补丁`）。
3. **透明化「当轮上下文检视器 (Context Inspector)」**：
   - 每轮对话均可逐字段查看：推理模式（真实模型 vs 本地确定性模拟器）、延迟、注入模型的 `RuntimeState` 快照、所有世界书条目的 **`✅ HIT` / `⬜ MISS` 判决与原因**，以及完整可复制的 OpenAI `messages[]` JSON Payload。
4. **双模模型网关（零依赖 Node.js 代理 + BYOK + 离线模拟器）**：
   - 零外部依赖的 `server/index.mjs`（`GET /api/health`、`POST /api/llm/chat`），支持 `.env` 服务端 Key 或前端弹窗按请求透传 BYOK（兼容 OpenAI / DeepSeek / OpenRouter / SiliconFlow），绝不打印 API Key 日志；静态部署无后端时自动支持浏览器直连或开箱即用的本地确定性模拟器。

---

## 快速启动

环境要求：Node.js >= 20（已于 Node 26.5 + npm 11 验证）。

```bash
# 1. 安装依赖
npm install

# 2. （可选）配置真实模型网关 Key；不配置亦可直接完整体验本地确定性模拟器
cp .env.example .env
# 编辑 .env 填入 LLM_API_KEY / LLM_BASE_URL / LLM_MODEL

# 3. 同时启动后端代理网关 (:8787) 与前端工作台 (:5173)
npm run dev
```

打开浏览器访问 `http://localhost:5173`。
也可直接在页面右上角点击 **「本地确定性模拟器 / 模型配置」** 胶囊，填入任意 OpenAI 兼容 API Key 并点击 **「一键 Ping 测试」** 切换至真实模型推理。

---

## 评审试玩与演进验证指南

顶部版本时间轴已预置完整不可变演进版本，任意版本均可直接试玩、直改或通过右侧 AI 助手二次编辑：

| 版本 | 里程碑定位 | 建议验证动作 |
| :--- | :--- | :--- |
| **`v1.0`** | 初始版（纯私信） | 在私信页与苏晚自由聊天；可在此版本点击右侧 **`R1 加客厅按钮`** 现场重放 Round 1 编辑链路。 |
| **`v2.0`** | 界面修改版（Round 1） | 点私信右上角 **`去客厅看看 →`**，点底部 **`放下夜宵`** 按钮，返回私信看到场景动态卡并继续聊天；可在此版本点击右侧 **`R2 按钮迁热区`** 验证局部替换与 `actionId` 复用。 |
| **`v2.1`** | 局部微调版（Round 2） | 进入客厅，原底部按钮已移除，点击原木茶几上的 **`客厅茶几 · 放下夜宵`** 呼吸热区触发同一 `drop_midnight_snack` 动作并观察桌面夜宵道具出现。 |
| **`v3.0`** | 最终版（Round 3） | 在客厅茶几放下夜宵后返回私信，依次点击输入框上方的 **`🎯 世界书命中测试：海盐夜宵`** 与 **`⚪ 未命中对照：聊游戏/明天`**，在右侧 **`当轮上下文检视器`** 中对比 `✅ HIT` 与 `⬜ MISS` 判决与实际入模的 `messages[]`。 |

### 异常门禁与扩展功能验证
- **失败① 悬空动作**：点击右侧 `失败① 悬空动作` 预设 → 观察 `DANGLING_ACTION_REF` 精准拦截 `pet_phantom_cat`、原版本保持可玩 → 点击 **`一键修复为已有动作并复检`** 恢复绿灯。
- **失败② 草稿冲突**：点击右侧 `失败② 草稿冲突` 预设 → 观察 `STALE_BASE_VERSION` 乐观锁拦截 → 点击 **`基于最新草稿重新生成补丁`** 恢复绿灯。
- **自由创作与二次编辑**：点击左上角 **`新建作品`** 从零创建空白作品；或在左侧 **`作品数据资产`** 面板直接修改角色、热区坐标、世界书并保存提交为新版本；支持顶栏 **JSON 导出/导入**。

---

## 自动化测试与构建验证

```bash
# TypeScript 严格类型检查
npm run typecheck

# Vitest 单元测试 + Node 网关集成测试
npm test

# 生产构建（base: './'，兼容本地预览与 GitHub Pages 静态部署）
npm run build
```

测试套件（**19/19 全部通过**）覆盖：
- `tests/patchEngine.test.ts`（7/7）：Round 1 → Round 2 (`drop_midnight_snack` 复用) → Round 3 完整演进，`locateTargets` 精准去重，`STALE_BASE_VERSION`、`DANGLING_ACTION_REF`、`DANGLING_PAGE_REF`、`DISALLOWED_ROOT`、`INVALID_COORDS` 拦截，恶意/畸形 LLM 补丁 fuzzing 零崩溃，以及新建作品与通用场景扩展。
- `tests/runtimeEngine.test.ts`（3/3）：`私信 → 客厅放下夜宵 → 返回私信 → HIT / MISS` 完整状态传递、v2.0/v2.1 动作行为一致性与 `TurnContextAudit` / OpenAI `messages[]` 校验。
- `tests/server.test.ts`（9/9）：`server/index.mjs` 真实监听测试（`GET /api/health`、`POST /api/llm/chat` 参数校验、`.env` Key 防外泄拦截、12 组 SSRF 地址拦截、严格本地 CORS 白名单与 `504` 超时保护）。
