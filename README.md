# huspx-agent-plugins

面向编程助手的插件集合，通过 OMP marketplace 分发。

## 插件

| 插件 | 用途 | 兼容版本 |
| --- | --- | --- |
| [omp-magpie](plugins/omp-magpie/README.md) | Magpie 额度与来源、Key 预算、单账号刷新、API-key 登录及聊天、图片和听写模型发现 | OMP >=18.4.4；运行验收版本 19.8.2 |

## 安装

```sh
omp plugin marketplace add https://github.com/huspx/agent-plugins.git
omp plugin install omp-magpie@huspx-agent-plugins --scope user
```

安装后重新启动 OMP。在已验证的 OMP 19.8.2 中，`/reload` 不会重载本插件的 TypeScript 代码。`--scope user` 对当前用户的所有项目生效；仅当前项目使用时改为 `--scope project`。连接步骤与重载范围见[插件使用指南](plugins/omp-magpie/README.md)。

## 更新

```sh
omp plugin marketplace update huspx-agent-plugins
omp plugin upgrade omp-magpie@huspx-agent-plugins --scope user
```

更新的生效方式与安装相同。使用 project 范围安装时，管理命令也使用 `--scope project`。

## 许可证

[MIT](LICENSE)
