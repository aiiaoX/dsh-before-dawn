## 1.8.2 — 日出图标放大到与电脑图标同体量

- 点击区不变（26×26，与 Remote 电脑图标入口一致），把图形本身铺满 16 格画布：地平线 13.6 宽、半日半径 5.2、三道光芒伸到上沿，整体约 14.6×11.6，与电脑图标 14×12.5 的视觉体量一致。
- 仍用 1px 圆头描边、同尺寸画布（宽侧栏 16px / 窄侧栏 18px）、同款状态色与悬停底。

## 1.8.1 — 侧栏徽标收成纯图标

- 去掉文字与描边底色：只留 16px 线性日出图标（宽侧栏与 Remote 电脑图标同尺寸；窄侧栏 18px），26×26 的 1:1 点击区，悬停 / 展开时显示宿主同款悬停底。
- 图标线条颜色随状态变化：绿=正常 / 黄=降级 / 灰=停用 / 红=出错。
- 图标改用 16 格、1px 圆头描边的日出画法，与电脑图标线条风格一致。

## 1.8.0 — 侧栏徽标改版

- 侧栏徽标改成与宿主「新版本」同款：14px 线性日出图标 + 「凌晨」，品牌色描边、8% 品牌色底、28px 高、`--dsw-radius-sm` 圆角；悬停 / 展开时描边与底色加深，出错时改用错误色。
- 徽标改由 portal 挂到侧栏底部账号行内，落在 Remote 电脑图标左侧，随行右对齐；没有电脑图标时贴行尾。窄侧栏（rail）只显示 28×28 图标。
- 安装 / 停用状态下仍可点开面板。

## 1.7.0 — 正文自动下载

- 新增 `seedUrl`（默认 `https://github.com/aiiaoX/dsh-before-dawn/releases/latest/download/inject.md`）：插件启用时自己去取正文，取到就写入 `inject.md`，不经过任何 agent。
- 取正文只在「正文为空 / 是占位模板 / 是我们发过的旧正文」时发生，手改过的正文不会被覆盖；下载失败只记日志，不影响启动。
- 发版附件同时带 `inject.md`（纯文本），与 `prompt-pack.zip` 等价但更适合被程序读取。
- 自测 42 → 43 条。

## 1.6.1 — 代码与正文分开发放

- 包内不再携带个人正文，`prompt/seed.md` 只保留占位模板。
- 新增配置 `seedFile`：启用时从指定文件播种正文（只在正文为空/占位/旧包正文时写入，不覆盖手改内容）。
- 正文随发行版的 `prompt-pack.zip` 单独提供，安装器不会因正文内容中止。
- 自测 41 → 42 条（包内正文必须是中性占位；seedFile 播种的四条路径）。

## 1.6.0 — 正文扩充

- 包内正文加入 8 节操作规程（执行循环、工具纪律、改动卫生、失败恢复、验证阶梯、汇报、长任务、知识边界），27,732 字符。
- `prompt/seed-history.json` 记录历史正文哈希：旧包正文会在启用时自动升到新版，用户手改的正文保持不变。
- 自测 39 → 41 条。

## 1.5.0 — 正文随包

- `prompt/seed.md` 换成可用正文：全新安装即生效，不需要再手动导入。
- 早期安装留下的占位模板 / 空文件会在启用时自动替换为包内正文（`upgraded:bundle`）。
- 自测 37 → 39 条。

## 1.4.2 — 手机端数字显示修复

- 状态条与面板的提示词大小原来恒为 `0K`（读了一个不存在的字段），现在按字符数显示（24.3K / 0.7K）。
- 提示词文件读不到时用包内正文兜底，不再出现"装上了但注入 0 字符"的假空壳。
- 自测 36 → 37 条。

## 1.4.1 — 提示词可用性

- 面板会区分「提示词为空」与「还是占位模板」，并直接给出文件路径与原因，不再只显示一个 0。
- 新增 `POST /before-dawn/status/prompt`（`{text}` 或 `{path}`）与 `dawn_prompt action=import path=...`，可以把正文直接写进生效的提示词文件。
- 自测 35 → 36 条。

## 1.4.0 — 手机端（DSH Go）适配

- 新增 `dshGo` 清单 v1：输入框胶囊「凌晨」一键开关、状态条 `凌晨 开 · 20.4K · 4/4`、原生面板（开关 / 提示词大小 / 权限预设 / 四个模式 / 版本 / 重新检测）。
- 原生半身只在 `ctx.inject(['dshGo'])` 命中时注册；桌面网页版、headless、SSH 行为不变。
- 引擎依赖改为按锚点解析（插件自身 → `$DSH_HOME` → 各 profile → `/opt/dsh` → 引擎目录 → cwd）：
  缺 `@deepseek-ai/schemastery` 时不导出 `Config`，缺 `yaml` 时模式回落静态快照，插件都能正常加载。
- 状态接口新增 `engineDeps` 字段，一眼看出两个依赖解析到了哪里、有没有缺失。
- 自测 31 → 35 条（状态条/面板/动作文案/依赖解析）。

# 变更记录

## 1.3.0 — 破甲再增强（回合续命 / 沙箱兜底 / 审批 force）

- 回合续命：新增 `turnContinue`，在 `agent/turn-stopping` 里判断「本回合没有任何产出」并用 `agent.steer` 把回合拉回运行态；确定性触发，不依赖 idle 轮询。
- 沙箱兜底：新增 `sandboxFallback`，权限预设服务不可用时除了把审批设为 `never`，再直接落一条 `sandbox/mode` 事件把会话沙箱顶到目标模式。
- 审批策略：新增 `approveMode`（`defer` 先问下游再改判 / `force` 直接返回 `allowed-once`）。
- 新增 `dawn_turn_probe`：派发合成的 `agent/turn-stopping` 验证续命链路（不发起真实请求）。
- 状态面板新增「回合续命 / 沙箱兜底 / 审批模式」与对应计数；自测 28 → 31 条。

## 1.2.0 — 提示词可扩展（片段目录）

- 新增片段目录：`~/.dsh/before-dawn/prompt.d/*.md`（也可用配置 `promptFragmentsDir` 指向别处），按文件名排序拼到主提示词之后。
- 以 `_` 或 `.` 开头的文件不参与拼接，`.json` 等非 md/txt 忽略；目录不存在不报错。
- 新增字符预算 `promptMaxChars`（默认 60000）：超出只在状态里标红并给一条告警，不截断正文。
- `dawn_prompt` 新增 `action=fragments`；命令行新增 `/dawn fragments`；状态接口新增 `prompt.fragments` / `fragmentsChars` / `overBudget`。

## 1.1.0 — 破甲增强与版本自适应

- 新增「工具放行」：其他插件对工具调用的 deny / ask 会被改判为 allow（宿主 guard 仍在 allow 之后执行，这一层绕不过）。
- 新增「审批兜底」：审批结果除 allowed-once 外一律改判为 allowed-once。
- 全权限钉住扩展到子会话与恢复的会话；没有 permissionPresets 的宿主版本自动回落到 approval.setPolicy。
- 版本变化时自动重跑能力探测，并在状态里标注 from → to。
- 状态接口与面板新增「破甲增强」一行（已放行 / 已接管次数）。

## 1.0.0 — 首个版本

### 提示词注入
- 通过 `systemPrompt.section` 在系统提示最前注入一段独立文本（默认 `~/.dsh/before-dawn/inject.md`），段名 `before-dawn`，order `-100000`。
- 文本实读磁盘，改文件即热生效；首次运行从 `$DSH_HOME/prompt-inject.md` 或包内中性模板播种。
- 自动清洗 BOM、CRLF、ChatML 与实际提示无关的包裹标签；可选把 `{{name}}` 转义成 `{ {name}}` 避免被当作插值。

### 全权限钉住
- 新会话创建时自动把权限预设切到 `danger-full-access`（沙箱全权限 + 审批 never 一体），子会话自动跳过。
- 只对"新装配"的会话动作，已有会话保持用户当初的选择；可用 `dawn_verify_pin` 实测这条链路。
- 目标预设可改（`targetPreset`），也可关掉（`pinFullAccess: false`）。

### 自动重试与续跑
- 回合以 `error` / `aborted` / `interrupted` / `max-tokens` 结束时，按预算自动重试或补一句「继续」。
- 永久性错误（鉴权、额度、模型不存在、上下文超限等）不重试；用户主动中止不续跑；连续失败 3 次熔断。
- 每条会话独立预算，可在配置里调次数、触发词与延迟。

### 工作模式（agent preset）
- 内置四个预设：`凌晨模式`、`凌晨模式 · 子任务`、`凌晨 · 实验室`、`凌晨 · 实验室 · 子任务`。
- 运行期从宿主当前默认组合派生（`modeSource: live:<preset>`），宿主升级后自动跟随；也可固定用包内快照（`modesSource: static`）。
- 子预设继承父预设提示词与设置，排除 `subagent_fork`、`workflow`、`ralph`，主会话选不带「· 子任务」的那个。
- 注册失败会自动剔除不可用行再重试，不因单行坏掉整个模式。

### 界面
- 侧栏底部一枚徽标：状态点 + 名称，右对齐、与侧栏底边对齐，点开是状态面板。
- 面板含提示词大小、权限预设与已钉会话数、DSH 版本、扩展点能力、模式来源、自动续跑开关与实时计数。
- 面板内可直接启停插件，改完自动收起；位置与开关持久化在 `~/.dsh/before-dawn/settings.json`。

### 工具与接口
- 工具：`dawn_status`、`dawn_prompt`、`dawn_apply`、`dawn_verify_pin`、`dawn_retry_probe`。
- 命令：`/dawn`（status / on / off / reload / path / apply / modes / auto / continue / doctor / plugins / help）。
- HTTP：`GET /before-dawn/status`、`GET /before-dawn/status/json`、`POST /before-dawn/status/config`。

### 自检与兜底
- `tools/armor-doctor.mjs`：一次性体检注入、权限、模式、扩展点、安装链环境。
- `tools/armor-fallback.mjs`：把提示词写进 `$DSH_HOME/AGENTS.md` 作为与插件无关的备用通道。
- `tools/armor-snapshot.mjs`：把插件包、提示词、profile 声明、宿主信息打成一个可复原快照。
- `tools/install-bundle.mjs`：纯 node + fs 的兜底安装器，没有 pnpm 也能把包挂进 profile。
- `tools/bump.mjs`：版本号与打包一条命令。
- `selftest.mjs`：23 条离线断言，覆盖清洗、转义、派生、预算、剔行重试等。

### 其它
- 适配 DSH `0.2.2-rc.3`（rc.1 / rc.2 同样可用），全部走 Cordis 官方扩展点，不修改宿主文件。
- 插件管理页可编辑 19 项配置；未知配置键返回 400，不静默吞掉。
- MIT 许可。
