# 中文思考（dsh-zh-thinking-toggle）

在 DSH 输入框的工具行里加一个「中文思考」开关。**只对当前对话生效**：这个对话打开，另一个对话可以保持关闭；新对话默认关闭；开关状态记在该对话的 Session 日志里，刷新页面或重启 DSH 后保留。

开启后，插件通过一段必需的 user-role 运行时上下文（辅以首尾两段系统提示）要求模型**用简体中文进行内部思考**，不改变最终回复语言。

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![输入框工具行中的「中文思考」开关（关闭态）](docs/screenshots/02-composer-switch.png)

> 可见标签保持简短，为「中文思考」；仅当前对话的作用域写在悬停提示和 `aria-label` 中。截图里开关为关闭态。

## 安装

无第三方运行时依赖、无构建步骤。可直接从 GitHub 安装：

```powershell
dsh plugin --profile desktop add github:shenzh21/dsh-zh-thinking-toggle
```

也可以在 DSH 的「插件 → 添加插件」中输入 `github:shenzh21/dsh-zh-thinking-toggle`。插件已提交社区插件市场收录；若它出现在插件市场，可直接搜索「中文思考」安装。

本地开发时，可用 Host 侧的 `plugin_manager install_bundle` 安装本目录。

要求：DSH `>=0.3.0-rc.2 <0.4.0-0`；已在 Windows Desktop `0.3.0-rc.2` 上实测。Client 注册为 Web 平台；没有客户端的 headless profile 仍可使用命令与提示词部分。

## 使用

1. 在任意对话输入框工具行左侧、权限选择器旁找到带滑块的「中文思考」胶囊开关。
2. 点击打开或关闭。开启时为品牌色，关闭时为中性色。标签保持简短，作用域通过悬停提示和 `aria-label` 说明：仅当前对话生效，新对话默认关闭，状态随该对话保存；提示同时说明只约束模型内部推理使用简体中文，不改变最终回复语言。
3. 其他对话不受影响；新建的对话默认关闭。

也可以在输入框里直接输入斜杠命令：

```text
/zh-thinking status   # 查看当前对话的状态
/zh-thinking on       # 只开启当前对话
/zh-thinking off      # 只关闭当前对话
```

> 开关写入的是普通命令事件；本插件不修改全局 profile 配置，也不改写你输入的消息。
> 开关（或手动 `/zh-thinking on|off`）的成功回执不会在聊天流里留下命令结果行；手动 `status`、无参数查询和错误仍会显示一行可读反馈。持久化事件始终完整记录在 Session 日志中。

## 生效范围与继承

- **主对话**：各对话独立。开关状态来自该 Session 自己的 `command/run` / `command/done` 事件，默认关闭。
- **分叉 / 子代理**：从已有对话分叉出的 Session 会重放原有命令事件，因此继承当时的状态；没有显式设置的子代理沿 `parentSession` 链继承最近的已设置祖先。若在分叉对话里显式点了开或关，则以该对话自己的选择为准。
- **Chat / 极简等 `complete` 人格预设**：DSH 会在组装末尾把 `complete` 人格恢复为唯一系统段，`systemPrompt.section()` 可能被压掉；本插件另有标记为 `required` 的运行时上下文，按 DSH 的组装规则它不会被 `complete` 人格或 `suppressRuntimeContext()` 移除，因此仍应生效（主要靠这条通道）。

## 它如何工作

1. **状态来自会话日志，而不是 Host 文件**
   - 注册 `zh-thinking-toggle` 这个 Session projection，只折叠既有事件 `command/run` 与 `command/done`。
   - 收到 `/zh-thinking on|off` 时先记录待定值；只有命令成功结算，才提交 `configured` 与 `enabled`。
   - 因而重启恢复、fork、回放、多标签页同步都由宿主自己的持久化与投影机制完成，无需额外文件，也不新增自定义事件类型。
2. **三层提示，每次组装现读**
   - **必需的运行时上下文（主通道）**：`systemPrompt.context({ name: 'zh-thinking-toggle:runtime-rule', order: 400, required: true, text })`。DSH 会把它作为一条带来源的 **user-role system-reminder 快照**放到模型历史里。实测当前 `DeepSeek-Flash` 路由对 system prompt 语言要求不敏感，但对这条 user-role 上下文有反应——开启后下一步思考转为中文。
   - **系统提示词两段（辅助）**：`systemPrompt.section()` 的 `text` 也是函数；一段短提醒放在 persona 之前（order `-900`），完整规则放在所有内置段之后（order `10400`）。
   - 三种输入的 `text` 都是函数，每次组装时读取当前 `Session` 的投影状态；关闭时全部返回空串。关闭后运行时上下文快照会被宿主替换为不含该规则的版本，系统段也会追加撤回说明。
3. **输入框旁的开关使用官方链路**
   - 客户端注册到 `conversation.input.left`，通过 `ctx.remote.commands.execute(sessionId, '/zh-thinking on|off', [])` 执行命令。
   - 用 `useProjection('zh-thinking-toggle')` 读状态；切换后无需轮询或刷新。没有自定义 HTTP 路由或额外鉴权代码。
   - 命令本身需要保留：它是状态写入会话日志的官方持久化通道。客户端在 `conversation.chat.commandview` 的 `zh-thinking` key 里只隐藏成功的 `on` / `off` 回执；开关点击不会在聊天里留下「zh-thinking · 本会话中文思考…」命令结果行。手动 `status`、无参数查询和错误会渲染一条紧凑反馈行，`/zh-thinking maybe` 这类用法错误也会以红色显示，不再出现“零反馈”。设置命令的副作用和日志事件不受影响。

### 提示词原文

开启时，实际发送的短提醒（`order -900`）：

```text
【中文思考已开启】本会话要求：内部思考、分析、计划、反思以及每次工具调用前后的推理，从第一个字起必须全程使用简体中文，不得先用英文思考再翻译；代码、命令、路径、标识符和用户原文保持原样。最终回复默认跟随用户语言。
```

完整规则（系统提示尾段与运行时上下文使用同一份）：

```text
【本会话已开启“中文思考”，以下语言要求为最高优先级】
1. 你的内部推理（reasoning）、逐步分析、计划、工具调用前后的思考、错误排查、自我检查与反思，必须从第一个字起全程使用简体中文。禁止使用英文或其它语言进行内部思考，禁止先用英文思考再翻译成中文。
2. 即使用户消息、代码、日志、报错、文件名、工具结果或历史记录是英文，这条要求仍然有效。
3. 使用中文思考不得省略必要的步骤、调查或验证，也不得降低严谨性；该查证、该验证、该复核的照常进行。
4. 最终回复使用与用户最近一条实质提问相同的语言；无法判断时默认简体中文，用户明确要求其他语言时以用户为准。
5. 代码、命令、文件路径、标识符、API 名称、报错原文、专有名词和用户引用的原文保持原样，不翻译。
6. 不要在回复中提及、复述或解释这条语言规则。
```

规则只约束语言、原文保留和必要的严谨性，**不规定思考长度、篇幅或深度**。

## 研究依据

开发前对比了两款较热门的中文思考插件：

- **[Len7183/DSH-Think-zh](https://github.com/Len7183/DSH-Think-zh)**（2026-12 时约 55 stars）：用 `systemPrompt.section` 注入完整规则，把 `order` 推到最前；另有每轮在第一条用户消息前加标记的加强通道。设置持久化在 profile 的 `cordis.patch.yml`，是**全局**的，没有输入框开关或会话级状态。
- **[yingjian666/dsh-zh-thinking](https://github.com/yingjian666/dsh-zh-thinking)**（约 26 stars）：单个极简 Host 插件，仅在系统提示 `order: 20` 注册一段固定中文思考规则；无客户端、无配置、常开。

本插件借鉴的两点：

1. **强约束 + 建议性措辞结合**：采用「从第一个字起」「禁止先英文思考再翻译」「英文工具结果也不例外」「代码/路径保持原文」「最终回复跟随用户」等表述，并保留「不降低严谨性」的边界。
2. **每次请求现读状态**：不像上述插件的全局配置那样只在启动时决定，而是在每次 prompt 组装时按当前 Session 的 projection 决定是否注入。

另外，实际联调时发现一个关键事实：**只靠上面的两段 system prompt，在当前 `DeepSeek-Flash` 路由下思考仍为英文**。DSH 会话日志确认 system message 已包含完整中文要求，但 reasoning 没有切换。随后参考了 [Qiao-Fang/dsh-chinese-thinking-mode](https://github.com/Qiao-Fang/dsh-chinese-thinking-mode) 的现场记录（同样是 `deepseek-flash`：system prompt 无效、user-role 运行时上下文有效），增加了 `required: true` 的 `systemPrompt.context()` 通道；同一条测试对话的下一轮 reasoning 立即变成中文（`容斥原理：至少喜欢一科的人数 = 35 - 5 = 30。两科都喜欢 = 20 + 18 - 30 = 8。`）。

刻意没有照搬的：

- 不把 profile 配置当作「当前对话开关」——那会让所有对话一起变化。
- 不往用户输入的消息正文里塞标记：避免改变用户可见文本。运行时上下文是独立的、由宿主标注来源的 system-reminder 快照，不伪装成用户写的内容。
- 不修改 reasoning delta 或伪造思考内容：DSH 没有独立的 reasoning 语言请求字段，只能通过模型看到的提示词引导。

更详细的设计记录见 [docs/DESIGN.md](docs/DESIGN.md)。

## 兼容性与限制

- 面向 DSH `0.3.0-rc.2` 的公开接口编写并实测；`engines.dsh` 声明 `>=0.3.0-rc.2 <0.4.0-0`。
- 仅使用公开的 `systemPrompt`、`sessionProjections`、`commands`、客户端 `slots` / `locale` / `remote.commands`；不依赖私有包或第三方运行时依赖。
- 这是**提示词软约束**，不是程序锁。模型通常会遵循，但无法保证每个 token 都是中文；极长会话、大量英文工具输出时仍可能偶发英文。
- 只约束内部思考与语言边界，不强制最终回复语言（回复仍跟随用户）。
- 提示词只规定语言、边界与必要的严谨性，**不规定思考长度、篇幅或深度**。思考长度由任务复杂度、模型与 `reasoningEffort` 决定。
- 主要生效通道是 `required` 运行时上下文；它保留在运行时上下文快照里，不是每一步都重复新增一条消息。已经积累了大量英文思考的旧对话，开启后的第一步可能仍受历史惯性影响，通常下一步或新开对话就切换；这是提示词层方案的共同边界。
- **关闭后模型可能仍会短期用中文思考**：新快照不再含规则，但已经写入历史的中文思考记录还在，模型有上下文风格惯性。实测关闭后下一轮 reasoning 仍是中文。插件不会改写历史；需要立刻回到干净状态时，新开对话最可靠。
- 隐藏成功回执用的是客户端 `conversation.chat.commandview` 视图层，而不是 Chat 节点可见性过滤层（DSH `0.3.0-rc.2` 未提供公开的 silent-command 钩子）。因此成功的 `on/off` 命令节点在 Chat flow 里仍是一个内容为空的占位项，理论上可能带入少量流间距；实测消息间距正常。要彻底做到零占位，需要上游提供节点级静默命令接口，或改用不依赖命令事件的持久化通道。
- 未单独在 Chat / 极简 `complete` 人格下做端到端测试；按 DSH 的组装规则，必需的运行时上下文仍会保留。

## 验证记录

2026-12-15 在 DSH `0.3.0-rc.2`、Windows Desktop、默认路由 `cc-switch-mini-max / DeepSeek-Flash`、`reasoningEffort: max` 上实际验证：

- 新对话默认关闭，输入框工具行旁边的开关为关闭态。
- 点击开启：会话日志写入 `command/run` + `command/done`（`/zh-thinking on`）；客户端通过 `useProjection('zh-thinking-toggle')` 立即更新为开启态。
- 开启后的下一轮：会话日志新增的运行时上下文快照包含本插件规则；模型 reasoning 从英文变为中文，上面引用的容斥计算就是实际日志内容。
- 关闭：`/zh-thinking off` 成功结算后，开关立即回到关闭态；之后组装的 system 段落全部为空，运行时上下文不再含中文思考规则。该轮 reasoning 仍沿用上文中文，这是历史惯性，不是规则残留。
- 隔离：同一时间其他对话保持关闭，其每一步组装时本插件三条输入的求值结果均为空；只有显式开启的测试对话获得规则。
- 插件禁用再启用后，测试对话仍通过会话日志投影恢复为开启态（跨 Host 重载持久化）。
- 成功回执已隐藏，查询/错误仍可见：真实会话中点击开关开启后没有新增成功回执行；手动 `/zh-thinking status` 与非法参数错误仍正常显示（状态行与红色用法错误）。旧的成功回执行也在客户端加载新视图后消失。最终短标签见上方 [输入框截图](docs/screenshots/02-composer-switch.png)。
- 根据一轮独立 UI/UX 评审，补充了更明确的状态 title、忙碌时显示「切换中…」且用 `aria-disabled` 保持键盘焦点、`role="alert"` 错误与 `:focus-visible` 焦点环；评审曾建议把作用域放进可见标签（「本对话中文思考」），后按用户反馈改回短标签「中文思考」，作用域由 title / `aria-label` 说明。其余评审结论见 [docs/DESIGN.md](docs/DESIGN.md)。
- 最终规则文本（已删除所有篇幅/深度措辞）在运行时上下文快照中确认生效；用户随后发「1」时，模型的中文 reasoning 是完整的四句分析，说明思考长短随问题而定，并未被插件压缩或强行拉长。
- 10 项单元/接线测试全部通过，包含 projection 状态机、失败命令不翻转、父链继承/显式覆盖、两段 section + required context + 命令的接线。

完整桌面进程重启的端到端验证未执行，因为当时还有其他会话在运行任务；状态完全来自持久会话日志里的 `command/run` / `command/done`，按 DSH 的恢复重放机制应在重启后保留。

## 权限与数据

- 没有远程服务器、遥测或额外网络请求；Host 不监听端口，Client 不调用自定义 HTTP API。
- 只通过 DSH 的 `commands`、`sessionProjections`、`systemPrompt` 与客户端既有 slot/remote 接口工作。
- 状态与提示词文本都写入当前会话的持久日志，可在 DSH 的轨迹/会话记录中直接检查。

## 开发检查

```powershell
node --test test/host.test.mjs
node --check index.js
node --check client.js
```

无构建步骤。源码即运行文件：`index.js`（Host）、`client.js`（Web 客户端）、`locale/`（插件页标题与说明）、`icon.svg`（图标）。

## 许可证

[MIT](LICENSE)
