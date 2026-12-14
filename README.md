# 四合一工作台 / Four-in-One Workbench

CodexHost `manifestVersion: 2` 插件的 `0.9.3` 版本。右侧栏仍是一个**四合一工作台**，本次只扩大嵌入议事厅的可见高度并加入放大模式。

## 0.9.3 议事厅高度

- 议事厅画布默认高度约为面板高度 50%，内部保持自己的滚动。
- 议事厅 header 新增「放大 / 还原」；放大时接近占满整个面板高度，并将内容宽度上限从 760px 放宽到 1120px。
- 放大状态下任务板仍在下方，整个工作台可继续向下滚动。
- 原有「收起 / 展开」保留；收起时同时退出放大模式。
- 只改 `web/workbench-shell.mjs` 与 `web/style.css` 的壳层布局，不动议事厅原生 render、任务板和后端。

## 0.9.2 三条数据链

- **用量 → Prompt++**：顶部「带进增强」把当前会话/群的用量摘要注入本地 `previewTrial`；只出请求预览，不调模型。
- **用量 → 议事厅**：顶部「带进议会」把同一摘要预填到中部议题；不点提交就不开会。
- **任务 → 议会 → 记录**：任务详情发起议会时先登记 `fi.records.armCouncil`，关联 taskId、scopeId、marker、session 和当前用量；报告完成后轮询写回任务记录。
- **议会 → 任务**：中部「结论转任务」读取当前关联议会或最新有最终报告的议题，创建带 `topicId` 和结论摘要的任务卡；同 scope 已有该 topicId 时不重复建。
- **Prompt++ → 任务**：任务详情 Prompt++ 预览下方提供「回填到任务说明」，把本地预览请求追加到任务说明，不调用模型。

本轮不修改议事厅引擎、任务板后端和现有数据契约。

## 0.9.1 单右栏工作台

- 右栏只注册一个 `four-in-one-workbench` 标签；议事厅和任务板不再各自占一个入口。
- 顶部从 CodexHost 只读接口读取当前会话用量；看板绑定群聊房间时，聚合该群成员的真实上下文占用、累计 Token、输入/输出和缓存命中。
- 中部嵌入完整议事厅工作区；任务详情的「议事厅开会」会打开同一标签并带入议题。
- 底部保留原版群聊任务板的房间切换、从群消息建单、成员忙闲、自动派发、依赖与产物预览。
- 任务板标题状态不再改写整个组合标签的标题，始终显示「四合一工作台」。
- 左栏「上下文洞察」主面板仍保留，作为查看完整会话列表和对比详情的入口。

## 0.9.0 快速会议提速

- 快速档 panelist 提示词加入硬约束：只讨论，不调用工具、不读文件、不跑命令、不查网页、不写盘；回复不超过 400 字，直接给结论、理由、分歧/不确定点。
- 快速档单次 panelist run 超过 120 秒自动取消，保留已有内容并结束该 run。
- 标准/深度提示词路径不改。

## 0.8.9 会议等级与重复规划防护

- 快速（Rapid Panel）：硬上限 1 个议程、3 个子议程，强制单轮开场，不再跑批评/合成轮。
- 标准（Council）：硬上限 2 个议程、每议程 3 个子议程，保留一轮批评。
- 深度（对抗辩论/头脑风暴）：保持现状，明确为小时级、费钱。
- 同一议题已有活跃规划时不再启动第二份规划；已生成议程的议题不会被第二个 plan 追加。

## 0.8.8 右栏任务动作

- 任务详情新增「Prompt++ 写词」「议事厅开会」「查看记录」三个动作。
- Prompt++ 只调用本地 `previewTrial`；议事厅用 `api.rightSidebar.openTab("the-althing", { params })` 预填；记录只读 `fi.records.list`。
- 现有建单、派发、产物预览和后端逻辑不变。

## 0.8.7 默认待办筛选

- 任务看板首次打开、切换房间和返回当前群时默认选中「待办」。
- 用户手动切到其他筛选后，同一房间的后台刷新不会强行改回待办。
- 待办为空时复用现有「新建任务」空态引导。
- 仅改 `board/shared/board-view.mjs` 的筛选状态逻辑，后端和入口不变。

## 0.8.6 同名房间切换修复

- 看板下拉框标签带短 id 和任务总数，例如 `Group Chat · bb93 · 22`。
- 草稿会话的「切至」按钮不再固定取第一个房间，而是选择任务最多、最近活跃的房间；任务数相同时按短 id 稳定排序。
- 仅改 `board/shared/board-view.mjs` 的显示与切换逻辑，后端和入口不变。

## 0.8.5 原版看板右栏接入

- `web/index.mjs` 现在同时激活上下文洞察、议事厅和原版任务看板。
- 右侧栏改用原版「任务看板」富工作区，包含从群消息建单、成员忙闲、人工/自动派发切换和产物预览。
- 去掉自制薄 `four-in-one-workbench` 标签；原版 `task-board` 是唯一任务看板右栏入口。
- `board/web/style.css` 已合并进 `web/combined.css`；Web 入口实际引用同内容的 `web/style.css`，同时满足上下文洞察 Shadow DOM 对 `web/style.css` 的公开资源请求。
- `web/combined.css` 保留为合并样式源文件。
- `/althing` 命令仍由议事厅入口提供。

## 0.8.4 议事厅桥接热修

- Prompt++ 仍使用 `prompt/`，议事厅议题仍写入 `althing/`。
- 议事厅上下文保留插件根 `dataDir`，通过 settings 的绝对 `dataDir` 指向 `althing/`；这样宿主桥接仍能定位 `.codexhost/cli-credentials.json`，`althing/codexhost/threads` 才能读取真实会话。
- 迁移仍只复制缺失文件，源目录只读。

## 0.8.3 数据隔离与迁移

- Prompt++ 使用 `dataDir/prompt/`；议事厅使用 `dataDir/althing/`；任务板和 records 使用根数据目录。
- 首次激活从同级旧 `codexhost-prompt-enhancer/`、`the-althing/` 复制缺失文件；目标已存在不覆盖，源目录只读。
- 右栏当前房间没有开放任务时，回退到其它房间的板数据；若仍为空，显示空态并提示去完整工作台新建任务。

## 0.8.2 右侧栏

历史版本曾注册自制 `four-in-one-workbench` 标签；0.8.5 已改为原版 `任务看板` 富工作区：

- `showInGuide: true`，出现在右侧栏引导页；
- `pinInStrip: true`，常驻右侧栏顶栏；
- `render(host)` 读取 `board.overview.allTasks`、`context.resolve` 和 `fi.records.list`；
- 显示当前房间任务、选中任务详情、自动记录；
- `Prompt++ 写词` 只调用本地 `previewTrial`，不调用模型；
- `议事厅开会` 调用 `api.rightSidebar.openTab("the-althing", { params })`，打开已有议事厅右栏标签并预填任务、会话和关联标记；
- `刷新记录` 只读 `fi.records.list`。

没有 `api.rightSidebar` 时安静跳过，不硬造浮窗。

## 0.8.1 容错修复

- 自动记录轮询按每条议会关联单独 `try/catch`。
- 坏关联被标记为 `error` 并保留错误文本，不再无限重试，也不会阻断同轮其它好关联。
- `polling` 标志在 `finally` 中复位；一轮错误不会让后台停止轮询。
- 兼容 `althing/topics/list` 返回数组或 `{ topics: [] }` 两种 envelope。

## 0.8.0 的工作流

### 任务底座

- 左栏只保留**按房间分组的任务列表**，不再把议会做成并列入口。
- 每条任务显示状态、优先级、负责人和房间来源；普通 `todo` 也会显示。
- 中栏选中任务后显示事实、需求说明、三个动作和任务记录。
- 右栏显示当前会话的真实只读上下文与 Token 用量；会话可在下拉框切换，不会离开当前任务。

### 任务上的能力

1. **Prompt++ 写清需求**
   - 将任务标题、说明和状态预填到 Prompt++ 试跑草稿。
   - 把当前会话真实用量作为 `evidence` 放进预览请求。
   - 只生成预览不会调用模型；只有用户点「试改写」等提交动作才会花钱。

2. **议事厅开会**
   - 预填任务、状态、负责人、房间、当前会话和真实用量。
   - 会启动表单打开后仍需用户点击「立即召开议会」，不会自动调用模型。
   - 任务会获得一个内部关联标记；用户关闭表单时不会产生模型调用。

3. **结论与用量自动回写**
   - 后端记录服务在 `task-records.json` 中维护任务记录和待关联议会。
   - 议会达到 `completed/archived` 且有报告或议程结论后，后台轮询自动把结论写入任务记录。
   - 页面每 3 秒只读刷新记录区；不需要用户再点“保存”或“同步”。
   - 会话用量在查看任务时自动去重保存，避免相同快照反复增加。

## 数据来源

| 区域 | 数据来源 | 说明 |
|---|---|---|
| 会话选择 | `althing/codexhost/threads` | 宿主真实线程列表 |
| 任务列表 | `board.overview.allTasks` | 全部房间、全部状态，包含普通待办 |
| 右栏用量 | 同源 `POST /api/ch/v1/rpc` 的 `codexhost/thread/usage/inspect` | 只读；接口缺失或 401 时显示真实错误 |
| Prompt++ | 选任务 + `prompt/page/index.mjs` 页面 | 草稿与真实用量一起进入预览 |
| 议事厅 | 选任务 + `althing` 页面 | 任务上下文预填；提交前仍需用户确认 |
| 自动记录 | 后端 `fi.records.*` + `althing/topics/get` | 后台轮询，不依赖页面一直打开 |

## 后端记录接口

合并后端共 102 个方法（原 99 + 记录服务 3），无重名；设置仍为 19 项。

- `fi.records.captureUsage({ taskId, scopeId, session, usage })`
- `fi.records.armCouncil({ taskId, scopeId, marker, session, usage })`
- `fi.records.list({ taskId })`

记录文件位于插件的 `ctx.dataDir/task-records.json`，不会写入或删除旧 `group-task-board` 数据。

## 入口

- `page`: `page/index.mjs`
- `web`: `web/index.mjs`（上下文洞察 + 议事厅 + 原版任务看板合并 activate）
- `desktop`: `althing/desktop/index.js`
- `backend`: `backend/index.mjs`
- `widget`: 无

## Desktop 位置结论

Classic Desktop 扩展的官方槽位只有 `sidebar.thread-layout`、`sidebar.thread-badge`、`appearance.theme`，没有右侧栏 slot；它也没有“从 desktop 脚本打开插件页”的官方方法。因此 classic Desktop 继续使用完整插件页，不能靠私有 DOM 冒充右侧栏。

右侧栏由 **Web 入口**的官方 `api.rightSidebar.registerTab` 提供，适用于 CH Web 与独立 Desktop Shell；本包的 `web/index.mjs` 已按该契约注册原版「任务看板」富工作区。当前真实 Desktop 壳是否能显示该 Web 右栏仍需用户安装后亲眼确认。

## 打包与导入

在包根执行：

```bash
node tools/build.mjs
```

产物写到包外的 `../dist/four-in-one-workbench-0.9.3.zip`。Desktop 从「设置 → 插件」导入，Web 从「插件」工作区导入并启用；开发期可用 localDir，但不要把 `dist/` 放进包目录。

## 当前边界

- 真实模型调用、真实 Desktop shell、Release 发布未在自测中执行。
- Prompt++ 的预览和记录管线已测；真正提交增强/试跑仍需用户确认，可能产生费用。
- 右栏同源用量接口在真实宿主登录态下需要 Antigravity/老板复验。
- 旧 `group-task-board` 和新版看板不能同时占用 `39741`；升级前必须停旧看板。旧数据和安装目录不删。
