# codex-api-switch

一个轻量版 Codex API 渠道切换工具。用户只需要保存 `baseUrl` 和 `apiKey`，之后可以像 CC Switch 一样快速切换 Codex 使用的 API 渠道。

## CC Switch 思路简析

CC Switch 的关键不是“劫持请求”，而是维护 provider 列表，然后把当前 provider 写入目标工具的配置文件。公开资料里它支持 Claude Code、Codex、Gemini 等工具，并把 Codex 配置写到 `~/.codex/config.toml` 与 `~/.codex/auth.json`。

本工具采用同样的轻量路线：

- provider 列表存放在 `~/.codex-api-switch/providers.json`
- 切换时写入 `~/.codex/config.toml` 的 `openai_base_url`、`model_provider`、`forced_login_method`
- 切换时写入 `~/.codex/auth.json` 的 `OPENAI_API_KEY`
- 每次写入前自动备份到 `~/.codex-api-switch/backups/`

## 安装

在项目目录执行：

```bash
npm link
```

之后可以使用两个命令名：

```bash
cas --help
codex-api-switch --help
```

也可以不安装，直接运行：

```bash
node ./bin/cas.js --help
```

如果 `npm link` 因为 `/usr/local` 权限失败，也可以手动链接到用户目录：

```bash
mkdir -p ~/.local/bin
ln -sf "$(pwd)/bin/cas.js" ~/.local/bin/cas
ln -sf "$(pwd)/bin/cas.js" ~/.local/bin/codex-api-switch
```

## 使用

### 可视化界面

启动本地界面：

```bash
cas web
```

然后打开：

```text
http://127.0.0.1:17667
```

如需指定端口：

```bash
cas web --port 18080
```

界面逻辑参考 CC Switch 的小白路径：

- 先确认目标应用：当前工具写入 `Codex CLI`
- 新增渠道时选择渠道类型：`Codex`、`Claude` 或 `自定义`
- 选择 `Codex` 或 `Claude` 后会自动出现模型预设，不需要手动记模型名
- 渠道名称里包含 `codex`、`gpt` 或 `claude` 时，会自动切换到对应类型
- 保存后在右侧渠道卡片点击 `启用`，配置会立即写入 Codex
- 每次启用前都会自动备份 Codex 配置

### 命令行

快速输入并立即切换：

```bash
cas quick --name my-api --base-url https://api.example.com/v1 --api-key sk-xxx
```

更安全地从 stdin 读取 key：

```bash
printf '%s' 'sk-xxx' | cas quick --name my-api --base-url https://api.example.com/v1 --api-key-stdin
```

保存 provider，但不立即切换：

```bash
cas add --name openrouter --base-url https://openrouter.ai/api/v1 --api-key sk-xxx --model gpt-5.5
```

切换到已保存 provider：

```bash
cas use openrouter
```

查看列表：

```bash
cas list
```

恢复最近一次备份：

```bash
cas restore
```

## 注意

Codex 当前官方配置支持 `openai_base_url` 覆盖内置 OpenAI provider，也支持 `model_providers.<id>.base_url` 等自定义 provider 配置。本工具优先使用最简单、兼容性最高的内置 provider 覆盖方案。

API key 会保存在本机 `~/.codex-api-switch/providers.json` 和 `~/.codex/auth.json`，文件权限会尽量设置为 `0600`。
