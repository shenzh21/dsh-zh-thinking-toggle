# 设计记录：中文思考开关

## 目标

做一个「只对当前对话生效」的中文思考开关，与现成插件的区别：

| 需求 | 现成中文思考插件 | 本插件 |
|---|---|---|
| 真正改变模型推理语言 | 多数通过系统提示词引导 | 同：双段系统提示词引导 |
| 新对话默认关闭 | 多数全局常开或写入 profile 配置 | 是：Session projection 的初始值为 off |
| 当前对话独立开启/关闭 | 仅 `dsh-thinking-zh` 有进程内 `/thinking-zh` | 是：每个 Session 独立，显式 on/off 写进会话日志 |
| 重启后仍记住 | `dsh-thinking-zh` 不持久化会话覆盖 | 是：命令事件重放 |
| 输入框旁一键切换 | 多数没有输入框控件；`dsh-thinking-zh` 需要手打命令 | 是：输入框工具行左侧、模式选择器旁的开关 |

## 两款热门插件的实现

### Len7183/DSH-Think-zh

- Host 侧 `systemPrompt.section({ name: 'dsh-think-zh/language', order: -1000000, text: ... })` 注入完整规则，并在 `system-prompt/assemble` 末端将本段重排到最前。
- 可选 `agent/pre-step` 通道：在每轮第一条可注入用户消息前加上固定前缀，按前缀幂等。
- 设置通过 `configForms.get('dsh-think-zh')` 写入 profile 配置；`thinkingLanguage` 为 volatile 字段，改设置后下一次请求生效，但作用范围仍是整个 profile。
- 没有会话级状态，也没有输入框旁的开关。

### yingjian666/dsh-zh-thinking

- 单文件 Host 插件，`inject = ['systemPrompt']`，`section({ name: 'language:zh-thinking', order: 20, text })`，固定文本、常开。
- 没有客户端、没有 Config schema 或交互开关；无自定义依赖。
- 局限：常开意味着无法按需关闭；提示词是否被完整保留取决于 preset（两阶段锚定 preset 首轮可能过滤掉）。

## 本插件的取舍

### 1. 状态：Session projection 折叠命令事件

`command/run` 在 handler 执行前落日志，`command/done` 在结果确定后落日志。Projection 只在两者配对成功时提交：

```
init:      { enabled: false, configured: false, pending: null }
run on:    pending = { commandId, wanted: true }
done ok:   { enabled: true, configured: true, pending: null }
done err:  pending = null
```

`configured` 的作用是区分「从未设置」与「明确关闭」：未设置的分叉/子代理可继承父链，明确关闭则阻断继承。

为什么不用 Host JSON 文件：Session 日志自带恢复、fork 继承、回放与多标签同步；自定义 HTTP 路由和鉴权都不需要写。为什么不用自定义会话事件：DSH 对未知持久事件类型有严格约束，而 `command/run`/`command/done` 已是第一方事件。

### 2. 提示词：运行时上下文为主，系统段为辅，不修改用户消息

- `zh-thinking-toggle:reasoning-language-prime`，order `-900`：身份段（-1000）之后、persona（0）之前，短提醒。
- `zh-thinking-toggle:reasoning-language`，order `10400`：所有内置段（含 persona suffix 10200）之后，完整规则。
- `zh-thinking-toggle:runtime-rule`，runtime context order `400`，`required: true`：作为带来源的 user-role `<system-reminder>` 快照进入模型历史，位于内置运行时上下文之后。
- 三者都只用 `text: (context) => ...` 的函数形式，`interpolate: false`，关闭时返回空串。
- **实测校正**：只实现两段系统提示时，`DeepSeek-Flash / reasoningEffort: max` 的真实会话日志里 system message 已包含完整中文规则，但 reasoning 仍是英文。增加 required 运行时上下文后，下一轮 reasoning 立即变为中文（`容斥原理：至少喜欢一科的人数 = 35 - 5 = 30。两科都喜欢 = 20 + 18 - 30 = 8。`）。因此运行时上下文是主通道；系统段保留作辅助与撤回提示。Qiao-Fang/dsh-chinese-thinking-mode 的现场记录也报告了相同现象。
- `required: true` 使该上下文在 `suppressRuntimeContext()` 或 `complete` 人格下仍被组装保留；系统段在 `complete` 人格下可能被宿主压成唯一段，此时主要依靠运行时上下文。
- 不使用 `agent/pre-step` 改用户消息，避免可见文本污染和缓存扰动。
- 规则只约束语言、边界与必要的严谨性，**不包含长度、篇幅或深度要求**；思考长度由任务复杂度、模型与 reasoningEffort 决定。

### 3. UI：输入框工具行左侧的 compact switch

- Slot：`conversation.input.left`，order `20`（在 `agent-preset` 之后），`locale` 绑定独立命名空间。
- 标签：可见文字保持简短，为「中文思考」；`title` / `aria-label`（「中文思考（仅当前对话）」）补充作用域与效果：“只约束内部推理、不改变回复语言；仅当前对话，新对话默认关闭，状态随对话保存”。这是按用户反馈做的取舍：不在可见标签里额外加“本对话”三字。
- 组件：`role="switch"` + `aria-checked` + `aria-label` + `title` + `aria-busy`；忙碌时用 `aria-disabled`（不用原生 `disabled`，保住键盘焦点）并显示「切换中…」；错误用 `role="alert"`，原因同时进入可见文本（截断）和 title；焦点环只在 `:focus-visible` 匹配时显示，鼠标点击不常驻外环。
- 状态：`useProjection('zh-thinking-toggle')`。
- 动作：`ctx.remote.commands.execute(sessionId, '/zh-thinking on|off', [])`。
- 选择性命令回执：客户端在 `conversation.chat.commandview` 注册 key `zh-thinking` 的 `CommandFeedbackRow`。成功的 `on` / `off` 参数返回 `null`（不显示开关回执行）；手动 `status`、无参数调用、非法参数和错误则渲染一条紧凑的 `>_ zh-thinking · …` 反馈。开关触发的成功命令仍完整写入日志。
- 颜色：仅使用 live Theme 列出的 `--dsw-alias-*` token。

### 4. 已评估但未采用

- **在 profile 放全局对称开关**：无法满足「这个对话开那个对话不开」。
- **每轮前缀注入**：会改写用户消息正文；改用来源明确的 required 运行时上下文，效果相同但不会伪装成用户输入。
- **自定义 HTTP API + Host 文件**：需要自己处理鉴权、Origin 与多端同步，且状态无法随会话日志恢复。
- **强制改写 reasoning delta**：会伪造模型输出，且损坏日志真实性；拒绝。

### 5. UI/UX 独立评审后的修订与残留

独立只读 UI/UX 评审确认：位置、默认关闭、开启态辨识和基础 ARIA 达标。根据其发现做了上述修订：

1. **原全量隐藏会吞掉 `/zh-thinking status` 和错误** → 改成成功 `on/off` 才隐藏，查询/错误用紧凑反馈行显示；实测状态与红色错误行均可见。
2. **作用域和效果只藏在悬停 title** → 评审时曾把标签加长为「本对话中文思考」并明确 title；之后按用户反馈改回短标签「中文思考」，作用域由 title / `aria-label` 说明，title 明确“内部推理/不改变回复”。可见标签因此不直接写作用域，这是已知取舍。
3. **忙碌/错误/焦点可访问性** → `aria-disabled` 保持焦点、忙碌文案、可见错误文本与 `role="alert"`、`:focus-visible` 焦点环。
4. **残留（未彻底解决）**：成功的 `on/off` 节点虽然内容为空，但 `CommandNodeView` 的 `.callRow` 包装仍留在 Chat flow，可能带入少量流间距；DSH 0.3.0-rc.2 没有公开的 silent-command / 节点过滤钩子。当前实拍间距正常，若上游提供节点可见性过滤或改用非命令持久化通道，可做到完全零占位。

## 验证清单

- [x] 安装后插件 applied；客户端 slot `zh-thinking-toggle` active，Host 投影注册成功。
- [x] 输入框工具行出现「中文思考」开关，新对话默认关闭。
- [x] 点击开启后投影视图 `enabled: true`，命令事件成功；开关即时更新。
- [x] 开启的会话下一轮 system prompt + required 运行时上下文包含中文思考规则，reasoning 实际转为中文。
- [x] 关闭后投影 `enabled: false`，运行时上下文不含该规则，系统段撤回。
- [x] 另一个会话保持关闭且不注入规则（真实 Host 日志核对）。
- [x] 禁用/启用插件（Host 重载）后，开启对话通过日志投影恢复为开启。
- [x] 子代理/分叉继承规则由单元测试覆盖；显式关闭覆盖继承。
- [ ] 完整桌面进程重启（未执行：当时有其他会话运行中；状态在持久日志中，按恢复重放设计保留）。
- [x] 开关成功回执不再在聊天中留下可见行；真实会话验证开启后没有新增成功回执（最终短标签见 [docs/screenshots/02-composer-switch.png](screenshots/02-composer-switch.png)）。
- [x] 手动 `status` 与非法参数仍可见：真实会话中正常状态行与红色用法错误均正常显示（均为手动输入产生）；旧的成功回执行在客户端加载新视图后消失。
- [x] 标签写清作用域；忙碌/错误/焦点处理按评审建议更新（代码审查，未单独做强制使用读屏器的测试）。
- [x] 最终规则无任何长度/篇幅/深度要求；运行时上下文快照核对通过，随后「1」回合 reasoning 为完整的四句中文分析，长短随任务而定。
- [ ] 彻底消除隐藏命令节点的 flow 占位（需上游 silent-command 接口或不同持久化通道；当前实现仍保留空包装）。
