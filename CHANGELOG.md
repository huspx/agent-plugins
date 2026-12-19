# 更新记录

## 0.1.3（2026-12-19）

- omp-magpie 新增 `/magpie refresh` 单账号配额刷新，原生 `/usage` 面板展示当前 provider 可见的订阅来源。
- 插件新建的 provider 支持扩展上下文窗口、图片生成与编辑、听写模型发现和 Responses 会话关联。WebSocket 与 V2 远程压缩可分别启用。已有 provider 保留原模型和认证配置。
- 开发 SDK 和 standalone 验收版本升级至 OMP 19.8.2，最低加载版本仍为 18.4.4。更新插件后需重启 OMP。

## 0.1.2（2026-10-28）

- 更新 omp-magpie 新建 provider 的 OpenAI 模型兼容声明，使 task 的 `strict: false` 可显式传递；已有 provider 配置仍由用户管理。

## 0.1.1（已发布，2026-10-26）

- omp-magpie 面板生成文案使用英文，修复带身份探测诊断时共享 owner 租约的保留，并收紧凭据切换 smoke 的目标请求屏障。
- 更新 omp-magpie：展示账号额度、余额、Key 多周期预算和按账号归属的重置券库存，保留真实数值、未知读数及必要诊断。
- 最低 OMP 版本提升为 18.4.4；支持 Tern Native Details 与宿主 ANSI 回退，开发 SDK 与运行验收仍使用 18.12.6。

## 0.1.0（已发布，2026-10-25）

- 提供 `huspx-agent-plugins` marketplace 与自包含 MIT 插件 `omp-magpie`。
- 集成 OMP 原生 Magpie 用量，展示账号窗口、余额、重置时间和 gateway key 预算，支持本机、远程及代理路径前缀。
- 支持原生 API-key 登录的统一隐藏输入，接受字面值、环境变量名和 `!command`，以及已有 provider 的 TUI 配置与 CLI 列表、预览、确认保存。
- 支持显式创建缺失 provider、三种聊天协议、Magpie 模型与价卡转换；已有 provider 的地址、认证和最终模型元数据由 OMP 管理。
- 按网关、provider、key 隔离用量与价卡，支持多会话 owner 共享、凭据调和和取消。
- 最低支持 OMP 18.4.1；开发 SDK 与运行验收版本为 18.12.6。
