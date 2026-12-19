# omp-magpie

在 OMP 的原生 `/usage` 面板中查看 [Magpie](https://github.com/yetone/magpie) 的账号窗口、余额、自然重置时间、当前 gateway key 的 token 和金额预算，以及重置券库存和订阅来源。支持本机网关、远程网关和代理路径前缀。可附加已有 provider，也可显式创建 provider，发现聊天、图片和听写模型。

## 使用条件

- **OMP >=18.4.4 的稳定版本**。运行验收仅使用 **19.8.2**；允许其他版本加载不等于已验证其兼容性。
- Magpie 已运行，且网关地址可访问。
- OMP 使用 gateway API key 或本机无鉴权方式连接 Magpie。请使用独立 provider；带 OAuth、原生 ranking 或其他用量插件的 provider 不符合附加条件。

这些认证要求针对 OMP 到 Magpie 的连接。Magpie 内部仍可使用其支持的订阅账号。插件为自包含安装包，无需额外安装 Node.js、npm 或 Bun。

## 安装与查看用量

```sh
omp plugin marketplace add https://github.com/huspx/agent-plugins.git
omp plugin install omp-magpie@huspx-agent-plugins --scope user
```

重启 OMP，选择 Magpie provider 下的模型，再输入：

```text
/usage
```

已有名为 `magpie` 的合格 provider 通常无需额外设置。其他已有 provider 可使用下面的配置向导。原生成本区域的交互由 OMP 和终端提供，用量查询可直接使用 `/usage`。

Tern 的 TSP 协商成功时，使用原生 Overview/Details；在 Details 查看全部额度、余额、Key 预算及账号库存说明。标签仅保留账号、窗口和必要的 pool 区分，数值及自然 reset 由宿主展示。无 Tern、原生渲染被禁用或未协商成功时，OMP 使用 ANSI 面板，插件仍提供同一份用量报告。Overview 最多显示四个额度桶；ANSI Details 的每组说明可能截断，必要诊断也可通过 RPC 模式的 `/usage` 查看。

插件生成的面板标签、周期和诊断使用英文，与 OMP 原生界面一致；账号名、窗口名及服务端说明保持原文。


### 手动刷新单个账号

在交互会话中选择已连接的模型，输入 `/magpie refresh`，再选中要刷新的账号。列表只显示上游路由、序号和掩码。同一路由下账号名仅大小写不同或多个席位共用账号时，无法唯一定位的目标会被排除。取消、切换 provider 或绑定变化时不会提交刷新。非交互模式不支持此操作。

刷新会将所选卡片的原始 `provider` 和 `user` 作为查询参数发送给当前 Gateway 的 `POST /v1/magpie/quotas/refresh`。级联由该网关转发。代理访问日志可能记录账号参数。网关接受请求后，插件让 OMP 失效对应 provider 的用量缓存并重读。只有读到所选账号的有效额度或余额才提示已重读。延迟读取和重读失败会分别提示，可稍后查看 `/usage`。供应商可能限频，读数不一定立即变化。单独打开 `/usage` 或使用面板 Refresh 不会触发该 POST。

### 如何理解订阅来源

同一 provider 和凭据下的会话共享可见来源。本地账号和远程订阅可以同时显示，切换模型不会将备注限定为当前模型的来源。

插件读取 `/v1/magpie/accounts?models=1`，与同一连接的可见模型和额度卡交叉判断。用量备注中的 `local account visible` 表示可见本地账号，`remote subscription visible` 表示可见远程订阅，`route only` 表示仅有 Codex 路由证据，`unknown` 表示无法判断。多个账号可能共用相同路由，备注不代表 OAuth 仍有效或本次请求命中了特定账号。账号列表不可读时仍分别展示可用的额度和预算。

## 原生登录与创建 provider

在交互会话中输入 `/login magpie`，或在 shell 中运行：

```sh
omp login magpie
```

按提示输入网关地址和 `apiKey`，检查确认摘要后输入 `yes`。同一个隐藏输入框接受字面值、环境变量名或以 `!` 开头的命令，解析规则与 OMP 的 `apiKey` 一致。例如，先设置环境变量：

```sh
export MAGPIE_GATEWAY_KEY='替换为你的 gateway key'
omp login magpie
```

在 `apiKey` 提示框中输入 `MAGPIE_GATEWAY_KEY`。OMP 原生认证保存输入配置，使用时解析；插件以解析后的 key 核验网关，认证不进入插件设置或确认摘要。环境变量从 OMP 进程当前环境读取，`!command` 的执行与缓存遵循宿主规则。取消或网关校验失败时不保存连接和认证。

TUI 登录成功后，通过 `/model` 选择模型，插件不会自动切换当前模型。CLI 登录保存后退出，下一次交互会话初始化时创建 provider。新环境可先启动交互 OMP，再选择插件模型；`-p`、RPC、启动参数 `--model` 和严格恢复需要宿主在启动时已能解析的模型。

默认登录 ID 为 `magpie`；显式声明 `createProvider:true` 的其他 ID 也可登录。登录不替换已有宿主 provider；插件创建的 provider 重新登录时沿用当前宿主地址。已有 provider 的用量连接使用配置向导。

## 为已有 provider 配置用量

在 TUI 中输入：

```text
/magpie setup
```

选择已有 provider，确认页显示当前 ID、网关地址和认证来源，无需重输地址或 key。确认后核验并保存用量连接，保留其他连接；取消不保存。地址、认证和模型定义在 OMP 中管理。

在 shell 中先列候选、预览，再显式确认：

```sh
omp --no-session -p '/magpie setup --list'
omp --no-session -p '/magpie setup --provider magpie-remote'
omp --no-session -p '/magpie setup --provider magpie-remote --yes'
```

将 `magpie-remote` 替换为已有 ID。列表和预览不保存、不查询网关，也不调用模型生成；只有 `--yes` 才核验并保存。CLI 尚无可用默认模型时，先在交互会话配置，或通过 `--model` 指定已有可用模型。

## 高级连接配置

以下命令在 shell 中执行。`connections` 是 JSON 数组字符串，**每次设置都会替换整个列表**；多连接须写在同一个数组中。设置生效规则见[配置更新与重载](#配置更新与重载)。

### 附加已有 provider

只声明 OMP provider ID：

```sh
omp plugin config set omp-magpie connections '[{"providerId":"magpie-remote"}]'
```

插件从 OMP registry 读取有效地址与认证。显式连接生效后，无需先发送消息即可查询用量。更改 provider 地址后，动态模型读取和用量调和均以宿主当前地址为准。

### 显式创建缺失的 provider

```sh
omp plugin config set omp-magpie connections '[
  {
    "providerId": "magpie-remote",
    "createProvider": true,
    "baseUrl": "https://gateway.example.com/magpie"
  }
]'
omp login magpie-remote
```

`baseUrl` 仅用于 `createProvider:true` 且 provider 缺失时的创建。已有 provider 始终读取 OMP 的有效地址。新建 ID 必须以小写字母开头，只包含小写字母、数字和连字符。

原生登录保存认证；已有宿主凭据时可直接使用，本机无鉴权网关可跳过登录。重启后通过 `/model` 选择模型；CLI 启动模型和严格恢复仍需宿主预先可解析的 provider。

### 配置项

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `autoAttach` | `true` | 识别启动时已有的 `magpie` 和当前 Magpie provider；其他未声明 provider 在首次请求前识别 |
| `connections` | `[]` | 显式连接列表，不受 `autoAttach` 影响 |

每个连接的字段：

| 字段 | 说明 |
| --- | --- |
| `providerId` | 必填，OMP provider ID |
| `createProvider` | 默认 `false`；允许创建缺失 provider，不覆盖已有 provider |
| `baseUrl` | 仅显式创建时提供，作为缺失 provider 的创建地址 |
| `remoteCompactionV2` | 可选布尔值，默认 `false`，仅 `createProvider: true` 的创建项可填写。创建时为 Responses 模型启用 V2 远程压缩 |

创建地址接受 HTTP/HTTPS URL，不得含 query、fragment 或用户名密码；保留代理路径前缀。普通附加仅需 `providerId`，地址及认证在 OMP 中配置。

只使用显式连接时可关闭自动识别：

```sh
omp plugin config set omp-magpie autoAttach false
```

### 宿主认证与模型

已有 provider 的 `apiKey` 可在 OMP 的 `models.yml` 中配置，支持 `!command`、环境变量名和字面值。解析、缓存与凭据优先级由 OMP 负责，规则见 [Providers](https://omp.sh/docs/providers#credential-precedence) 和 [Custom models](https://omp.sh/docs/custom-models#add-authentication)。

插件核对推理、原生 usage collector 和模型 headers 的有效认证。不同 key 的预算不混用；需要不同 key 时建立独立 provider。多会话共享连接时，各自释放引用；冲突身份不会覆盖已有用量绑定。

新建 provider 从 Magpie 读取聊天模型、模态、reasoning、必要 token 上限与价卡，支持 Anthropic Messages、OpenAI Responses、OpenAI Completions 三种协议。已有 provider 的模型定义仍由 OMP 管理。

动态目录读取期间若网关地址或有效 key 发生变化，插件会丢弃旧请求返回的聊天模型、媒体模型和价卡。OMP 刷新失败时仍可能显示宿主缓存的模型。

插件新建的 provider 为 OpenAI Responses 和 OpenAI Completions 模型逐模型声明 `compat.supportsStrictMode: true`，让工具声明的 strict 值可以传给路由，例如 task 的 `strict: false`；其他工具仍可能发送 `true`。插件不设置 `toolStrictMode`，Anthropic Messages 模型不添加此 OpenAI compat 字段。已有 provider 只附加用量，不会改写其模型配置。

### 插件创建的模型能力

以下说明适用于 OMP 19.8.2。已有 provider 仍由 OMP 管理，即使在连接中声明 `createProvider: true`，也不会被插件重注册或改写。插件不会自动选择模型、修改 `models.yml` 或接管角色。

- 网关公布的 `max_context_window` 是大于标准窗口的安全整数时，可使用 OMP 的 `extendedContext` 切换窗口。实际窗口以 OMP 为准。加速等级沿用 `tier.openai`，自定义 provider 的 `ultrafast` 可能实际按 `priority` 发送。
- OpenAI Responses 请求使用宿主会话标识发送 `x-session-affinity`。模型声明 WebSocket 偏好，实际使用还需 OMP 的 `providers.openaiResponsesWebsockets` 开关，默认关闭。握手遇到 426 可回退 SSE，400 会报错。代理不支持 Upgrade 时保持关闭。
- 需要远程压缩时，在对应创建项中设置 `"remoteCompactionV2": true` 后完整重启。OMP 触发压缩时会通过 `/v1/responses` 向网关发送压缩上下文。插件只开启 V2，不主动开启 V1，也不改变阈值。仅启用 V2 的自定义 provider 在 HTTP 400 时可回退到普通模型摘要，其他错误遵循宿主行为。
- 图片与转录目录分别使用 `kind=image` 和 `kind=transcription`。用原生图片工具选择图片模型，有参考图时走 `/v1/images/edits`，无参考图时走 `/v1/images/generations`。听写使用 `modelRoles.dictation`，例如 `magpie/pi/codex/codex-transcribe`，其中首段为 OMP provider ID，后面保留网关完整模型 ID。实际名称按你的目录选择。录音会由 OMP 发往所选网关的 `/v1/audio/transcriptions`。
- 搜索沿用 OMP 的 `modelRoles.web` 和模型资格检查。网关的搜索能力取决于实际路由，HTTP 成功不保证能返回来源，插件不强制注册搜索后端。

## 配置更新与重载

`/magpie setup` 确认保存后立即应用当前会话。通过 `omp plugin config set` 在外部修改的插件设置，在会话启动或切换时重新读取；需要立即应用时可重新启动 OMP。

OMP 19.8.2 的 `/reload` 会刷新上下文、skills、文件命令、agents 和 MCP，但不会重新导入本插件的 TypeScript 代码或触发插件重读设置。首次安装、版本更新、停用或卸载后，重新启动 OMP 进程使变更完整生效。

## 用量与估价边界

- 账号配额、账号来源和当前 key 预算独立查询。无鉴权连接跳过 key 预算。插件不采集 Magpie 日志消费摘要或请求账本。
- 文本窗口保留原文说明，不生成虚假进度；未知额度、读取失败或空数据均有说明。“当前 key 未设置预算”仅描述 key 预算。
- 有限额度主要显示剩余百分比，必要说明保留“已用量 / 上限”和单位；多周期预算的说明标明类型及周期。美元余额使用原生绝对数值展示。
- 余额保留服务端币种，不把非美元余额换算成美元；不同账号、窗口和 pool 保持独立。面板保留核心用量与重置券库存，不展示套餐续费、最近服务、重置历史、holds 容量推算或原始调试字段。
- 标准价卡由 USD/token 转成 OMP 的 USD/百万 tokens；扩展价卡可表达单个长上下文阶梯。多阶梯和 1 小时缓存价格无法完整映射，缺价不表示免费。
- OMP 动态构造决定最终成本和模型上限，可能调整插件提交的值。动态模型刷新失败时，宿主可能回填缓存；这些宿主行为不作为插件创建失败条件。模型列表或参考价格未更新时，可刷新模型或重启 OMP。
- 成本为参考估算，实际预算、权限和扣费以 Magpie 服务端为准。

### 重置券与预算说明

- 重置券通过 `/quotas` 的 `resets` 读取，每个账号只展示一条库存说明。通用券显示数量；按窗口计数时分别显示 5 小时／每周库存及团队归属，不合并不同账号或窗口的券。
- 库存缺失或非法不补零；合法零库存保留。最近到期仅采用有效日期，日期缺失时显示未知；账号读取错误或延迟时附带已有诊断，不承诺实时可兑换。
- 当前仅展示库存和额度窗口的自然重置时间，不提供兑换入口。Magpie 本地 CLI 可通过 `magpie quota reset <Codex账号>` 手动兑换并默认要求确认，但 gateway 管理接口未暴露兑换操作；OMP 原生 `/usage reset` 也只接受宿主保存的 Codex／Claude OAuth 凭据。
- Key 预算 tokens 默认不含 cacheRead，仅 `cacheReads=true` 时计入；预算余额未扣在途预留，`spent=false` 不保证此刻可准入。金额预算中的未定价调用另作说明。
- OMP 的 Activity、顶部历史统计卡和 session cost 保持宿主数据源；插件不采集日志摘要或远端历史。当前通过会话 `/usage` 和 RPC 采集，尚未接入独立 `omp usage` 的实时加载。
- 刷新沿用 OMP 缓存；面板 Refresh 可能命中缓存，不等于强制刷新 Magpie 供应商卡片。带部分失败或 unknown 诊断的报告仍可能按成功 TTL 缓存，通常约 5 分钟并带 ±25% jitter。

## 常见问题

### 切换模型后没有 Magpie 用量

确认网关可达。未列入 `connections`、名称也不是 `magpie` 的 provider，在首次请求前才自动识别；需要切换后立即查询时，先显式声明连接并重启。关闭 `autoAttach` 后仅处理显式连接。

### 提示凭据冲突

检查宿主有效推理凭据、已保存账号和模型 headers 是否属于同一 gateway key。插件不会以另一把 key 查询预算，也不会更改宿主推理认证。

### 创建后缺少模型

创建需要至少一个具备有效上下文和输出上限的聊天模型。图片、转录模型还取决于网关分类目录、访问权限和宿主支持，单个分类不可用不会阻止聊天模型注册。缺价不代表免费。最终模型元数据由 OMP 构造。

### 普通 task 提示 `sourceSession` 或 `model` 错误

先检查实际调用是否传入这些 seance 专属字段；空字符串也属于传入。部分 OpenAI-compatible backend 在请求省略工具的 strict 字段时，可能把未填写的可选参数补为空字符串，从而触发普通 task 校验错误；模型也可能自行生成错误参数，需结合实际调用判断。

对于已有 provider，先确认所用 Magpie 路由接受 `strict: true` 和 `strict: false`。确认后可在 OMP 的 `models.yml` 中合并兼容配置。provider 级 `compat` 是模型的基线，逐模型 `compat` 可覆盖它；provider 的默认 API 不妨碍 Responses 模型继承该配置。如果 provider 下相关路由均支持 strict，可合并以下字段：

```yaml
providers:
  magpie-remote:
    compat:
      supportsStrictMode: true
```

需要单独配置模型时，在 `models` 列表中找到对应条目，将 `compat.supportsStrictMode: true` 合并到该模型的现有 `compat` 中，保留条目的其他字段。

这些片段只展示需要合并的字段，保留现有 provider、模型列表、认证和其他配置；先检查已有逐模型设置，不要覆盖有意设置的 `false`。安装或更新插件、附加 usage、执行 `/magpie setup`，以及对已有 provider 设置 `createProvider:true`，都不会重建或修复已有模型配置。修改宿主配置后完整重启 OMP。新建 provider 的声明也不能保证所有 backend 都接受 strict；如果路由拒绝该字段，应先确认路由的兼容能力。

配置字段与 strict 语义可查阅 [OMP 模型配置文档（19.8.2）](https://github.com/can1357/oh-my-pi/blob/v19.8.2/docs/models.md#compatibility-and-routing-fields) 和 [OMP 工具 schema 编码约束](https://github.com/can1357/oh-my-pi/blob/v19.8.2/packages/ai/src/utils/schema/CONSTRAINTS.md)。相关现象见 [OMP #16050](https://github.com/can1357/oh-my-pi/issues/16050)（普通 task 被空 seance 字段拒绝）及 [Magpie #3055](https://github.com/yetone/magpie/issues/3055)（Responses 路由的可选参数填充）。这些报告说明特定环境中的现象，不代表所有 Magpie backend 均有相同原因。

### 配置修改未立即反映

先按[配置更新与重载](#配置更新与重载)应用插件设置。宿主 `apiKey` 引用的解析与命令缓存遵循 OMP 规则；在外部 shell 修改环境变量不会改变已运行进程的环境。原生用量缓存命中时不会重新请求，插件在会话、真实请求与实际用量读取入口核对身份。

## 更新、停用与卸载

```sh
omp plugin marketplace update huspx-agent-plugins
omp plugin upgrade omp-magpie@huspx-agent-plugins --scope user
```

停用或卸载：

```sh
omp plugin disable omp-magpie@huspx-agent-plugins --scope user
omp plugin uninstall omp-magpie@huspx-agent-plugins --scope user
```

操作后的生效方式见[配置更新与重载](#配置更新与重载)。安装时使用 `--scope project` 的，管理时也使用相同范围。

## 许可证

[MIT](LICENSE)
