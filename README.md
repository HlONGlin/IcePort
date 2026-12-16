# IcePort

用中文管理台在 Edge 中切换轻量分区、启动 Windows 独立窗口，或从不同设备接续使用 NAS 上的 Firefox。独立分区默认一次只允许一台设备使用。

**[下载 Edge 扩展 ZIP](https://github.com/HlONGlin/IcePort/releases/latest/download/IcePort-Edge.zip)** · [中文安装指南](INSTALL.md) · [NAS 部署](studio/server/NAS.md) · [API 与 AI 授权](studio/server/README.md)

[隐私说明](PRIVACY.md) · [Edge 商店版构建说明](studio/EDGE-STORE.md)

## 第一次使用

1. 下载扩展，解压到固定目录。
2. 在 Edge 地址栏输入 `edge://extensions/`，开启「开发人员模式」。
3. 点击「加载解压缩的扩展」，选择直接包含 `manifest.json` 的文件夹。
4. 打开 IcePort 管理台，点「新建分区」。轻量分区可以直接使用。

![IcePort 中文管理台](studio/media/iceport-edge.png)

## 选择运行方式

| 使用场景 | 需要安装 | 数据保存位置 |
| --- | --- | --- |
| 同一台电脑上切换轻量分区 | Edge 扩展 | 当前 Edge 配置 |
| 为每个分区使用独立的 Edge 窗口 | 扩展与 [Windows 连接器](studio/README.md) | 本机独立目录 |
| 在电脑或手机上接续同一个浏览器 | [Linux NAS 服务](studio/server/NAS.md)，扩展可选 | NAS 上的 Firefox 档案 |

跨设备接续登录时，请选择「云端打开」。本机 Edge 使用自己的登录状态。轻量分区共享浏览器的部分资源，具体限制见[隔离说明](docs/how-it-works.md)。

## 从源码构建

在仓库根目录使用 Node.js 24 和 pnpm 10。仅构建扩展时执行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm ice:build
```

加载 `.output/iceport/chrome-mv3` 即可。Windows 上可运行 `pnpm ice:package` 生成 ZIP 和 SHA-256 校验文件。

### Linux NAS

在装有 Git、Node.js 24 和 Docker Compose v2 的 Linux 主机上，从 IcePort 仓库根目录执行以下命令。示例固定到已验证的 IceFlow 版本。已有源码时可以直接设置 `ICECORE_DIR`。

```sh
git clone --filter=blob:none --sparse https://github.com/HlONGlin/IceFlow.git ../IceFlow
git -C ../IceFlow sparse-checkout set native/icecore
git -C ../IceFlow checkout d584c74db05cc96c7f826bbabfaa1bfefa5831ac
export ICECORE_DIR="$(cd ../IceFlow/native/icecore && pwd)"
node studio/nas-package.mjs
mkdir -p "$HOME/iceport-nas"
tar -xzf .output/iceport/IcePort-NAS.tar.gz -C "$HOME/iceport-nas"
cd "$HOME/iceport-nas"
sh setup.sh --cloud
```

首次启动会生成 `.env`。按 [NAS 手册](studio/server/NAS.md) 配置 SSH 转发或 HTTPS 访问。请将令牌和浏览器数据保存在受保护的目录中。

### Windows 独立窗口

完成扩展构建后，准备 [IceFlow](https://github.com/HlONGlin/IceFlow) 源码、Rust 工具链和系统 Edge。在 PowerShell 中按实际路径设置环境变量。

```powershell
$env:ICECORE_DIR = 'C:\src\IceFlow\native\icecore'
pnpm ice:native
pnpm ice:start
```

[桌面端手册](studio/README.md) 包含出口绑定、分区迁移、设备锁和卸载步骤。

## AI 和开发验证

AI 接口默认关闭。NAS 管理员设置独立的 `ICEPORT_AI_TOKEN`，再为指定分区授权。HTTP、CLI 和 MCP 支持查看状态、管理配置和启停授权窗口。详见 [NAS AI 操作](studio/server/README.md#nas-ai-操作)。

```sh
npm ci --prefix studio/server/cloud --ignore-scripts
pnpm lint
pnpm typecheck
node --test studio/server/test/*.test.mjs studio/tests/nas.test.mjs studio/tests/transport.test.mjs
```

构建扩展和原生程序后可运行 `pnpm ice:test`。Docker 可用且已设置 `ICECORE_DIR` 时可运行 `pnpm ice:test:cloud`。

## 来源与许可

轻量隔离功能基于 [SplitSession](https://github.com/Misyuk-T/splitsession)，保留原作者版权声明及 [MIT 许可](LICENSE)。`docs/` 下的上游资料描述 SplitSession。IcePort 的使用与部署以本页和 `studio/` 下的中文手册为准。IceCore 由 IceFlow 独立维护，生成的 NAS 包会包含其源码，分发前请确认相应授权。
