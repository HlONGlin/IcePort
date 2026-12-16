# IcePort Studio 中文版

**[Linux NAS 网页版部署指南](server/NAS.md)** · [NAS 部署包](../.output/iceport/IcePort-NAS.zip) · [网页截图](media/iceport-cloud-manager.png) · [NAS 浏览器](media/iceport-cloud.png) · [手机布局](media/iceport-mobile.png)

在项目根目录运行 `pnpm ice:nas` 可重新生成 NAS 部署包。解压后运行 `sh setup.sh --cloud` 启用 NAS 私人浏览器，使用 `sh setup.sh` 可只部署配置服务。选择“云端打开”即可在网页操作 NAS Firefox。扩展的“数据中心 → NAS 网页管理台”只保存快捷地址，不需要本机连接器。网页和扩展使用同一套分区与使用权。升级扩展后，网页的“在 Edge 打开”入口可以通过本机确认页启动独立窗口。

IcePort 把 SplitSession 的轻量标签分区、独立 Edge 窗口、分区服务和 AI 接口放在同一套管理台中。支持 Linux NAS 网页和 Windows 桌面端。界面可从 Edge 工具栏弹窗、侧边栏或管理标签页进入。

[管理台截图](media/iceport-edge.png) · [侧栏截图](media/iceport-panel.png) · [本机扩展压缩包](../.output/iceport/IcePort-Edge.zip) · [服务端接口](server/README.md) · [设计演示](../iceport-demo.html)

## 在这台电脑上开始

1. 在项目根目录双击 **启动 IcePort.cmd**，也可以运行 `pnpm ice:start`。它会检查本机构建产物，在当前 Windows 用户下注册连接器并以前台方式启动服务。保持终端开启。只体验轻量标签分区时可直接进入第 2 步。
2. 在 Edge 地址栏输入 `edge://extensions/`，开启开发人员模式，选择“加载解压缩的扩展”，选中项目里的 `.output\iceport\chrome-mv3` 目录。使用 ZIP 时先解压，选择直接包含 `manifest.json` 的目录。ZIP 只包含扩展，独立窗口需要本项目的本机服务。
3. 请在专门的 Edge 配置里试用。此版本继承 Full 的访问所有网站、调试器及本机通信等权限。同一个 Edge 配置中先停用其他 SplitSession 版本，以免不同副本同时处理标签页。新扩展有独立 ID，不会自动继承旧版数据。
4. 固定 IcePort 图标，打开“管理台”。显示“本机服务在线”后，在“新建分区”里选择“独立窗口”。可设置名称、分组、语言、时区、窗口宽高及出口。点击启动，检查“设备与锁”，停止后再编辑。
5. 使用完毕先保存网页内容，再停止分区，按 Ctrl+C 退出服务。取消当前用户注册用 `pnpm ice:uninstall`，然后可以在 Edge 中移除扩展。移除扩展可能丢失其轻量分区数据。卸载连接器会保留本机独立数据目录。

**本机注册** 使用 `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.iceport.studio`，只允许 ID `opjklnjipmggipfjooamgbicgobojbpk`。无需管理员权限。移动项目时请先解除旧位置的注册，再从新位置启动。测试结束后已取消注册，日常 Edge 配置未安装扩展。

## 数据归属与迁移

| 内容 | 保存位置与范围 |
|---|---|
| 轻量标签分区与域名规则 | 当前 Edge 配置内，沿用 SplitSession 的隔离和恢复功能，网络跟随当前 Edge |
| NAS 私人浏览器 | Linux NAS 的 `browsers/<分区 UUID>/firefox`，仅供所有者在管理台操作 |
| 独立窗口的浏览器数据 | 本机 `%USERPROFILE%\.iceport\profiles\<服务范围>\<分区 UUID>`，每个分区一个持久目录 |
| 分区名称、组、语言、时区、宽高、出口别名、版本、占用与共享策略 | 默认本机 `.iceport\metadata`，可切换到自部署服务 |
| IceCore 出站配置及预期 IP | 本机 `.iceport\nodes.json`，其中的连接配置以明文保存，需限制 Windows 文件权限 |
| 审计 | 服务端最近 1000 条事件，管理员可读。本机界面另显示当前进程最近 100 条事件 |

- **转至本机 Edge**。在运行中的分区打开普通网页，点击分区名称 → 转至本机 Edge → 选页面 → 核对地址 → 在本机打开。目标为运行扩展的 Edge 普通标签页，使用目标配置自己的登录状态。来源保留。只交接 HTTP(S) 地址，移除查询参数和片段，拒绝内嵌凭据及部分授权路径。仍请检查路径是否含私人信息。依赖参数或片段的页面可能需要重新导航。不会复制 Cookie、登录令牌、表单、历史记录和站点存储。
- **跨设备使用**。在不同设备上进入同一 NAS 网页，选择“云端打开”即可操作同一个 NAS 浏览器。使用“在 Edge 打开”时，在每台设备上连接相同的分区服务，打开同一个分区 ID。首次使用该设备时会创建新的本机数据目录。本机 Edge 档案及节点密钥不会同步至 NAS。设备上的同名节点需要各自配置。
- **把单份配置另存到另一套服务**。停止分区，点击名称 → 导出独立分区配置。切换服务后点“导入”，选择导出的 JSON。新建独占分区，会生成新 ID，不继承占用或浏览器数据。已有出口别名需先在本机配置。导入同一文件多次会创建多个分区。
- **从旧版导入**。在原扩展导出时关闭站点数据和标签页选项。管理台导入名称、颜色和域名规则。轻量分区按名称匹配，同域名规则可能被覆盖。
- 默认数据根目录可用 `ICEPORT_HOME` 更改。使用自定义目录或 `ICEPORT_DESK_PORT` 时，本机服务和启动扩展的 Edge 进程需要相同环境变量。请勿把本机数据目录放在公共网络盘或分享给其他用户。

## 固定出口与 IP 核验

管理台 → 出口节点 → 添加节点。输入本机别名和单个 IceCore 出站对象。下面的地址仅用于说明格式，需要换成自己的可用节点。

```json
{"type":"http","server":"127.0.0.1","port":8080}
```

- 可选择 HTTP、SOCKS5、Shadowsocks、Trojan、VMess、VLESS 单出站，具体字段按所编译 IceCore 的 `OutboundConfig`。本版本没有集成订阅解析、安卓 VpnService 或系统 TUN。
- 仅绑定节点时，保存过程验证内核能加载配置，真实网络可用性需要另行确认。要检查实际出口，请同时填写预期 IP 和可信的 HTTPS 检测地址。该地址需直接返回纯文本 IP，不能重定向。IP 以文本比较，IPv6 请使用服务实际返回的写法。
- 点击“绑定分区”或编辑空闲分区。启动时缺少节点、内核启动失败、IP 核验失败都会阻止启动。运行期间约每 15 秒复查，检测失败会关闭窗口，未保存内容可能丢失。绑定只影响独立 Edge 窗口。核验有时间间隔，无法保证每个请求都使用同一公网 IP，也不提供系统级流量保护。
- 使用系统安装的 Edge，支持独立数据目录、语言、时区和窗口尺寸。没有修改 Edge 内核或实现硬件指纹伪装。

## 自部署服务与独占

见 [服务端配置和接口](server/README.md)。默认嵌入本机服务，离线可用。跨设备部署时在一台可信主机运行 `pnpm ice:server`，使用单实例、本机磁盘和独立备份。服务只监听 `127.0.0.1:47652`，由受信任的 HTTPS 反向代理提供跨机访问，保留 Bearer 请求头。普通令牌和管理员令牌必须不同。不要把管理员令牌分发给普通用户。

在管理台“数据中心”选择“切换服务”，输入 HTTPS 根地址和访问令牌。切换仅在本机服务当前进程有效。重启后持续使用远程服务时，在启动本机服务前通过环境提供 `ICEPORT_SERVER` 和 `ICEPORT_REMOTE_TOKEN`。服务端地址变化会切换数据目录范围。切换前先关闭独立窗口，本机旧配置不会自动上传。HTTP 明文只接受 `127.0.0.1` 测试地址。

默认每个独立分区仅允许一个有效使用者。设备或 AI 启动时取得 90 秒租约，每约 15 秒续期，正常停止归还。被占用的配置禁止修改。管理员在“设备与锁”中按分区开启共享、恢复独占或强制解除占用。多人共享时先停止多余窗口，再恢复独占。强制解锁后其他客户端在下一次续租发现撤销才会停止，可能短时重叠。断网续租失败也会停止窗口。客户端崩溃时等待租约过期，设备时钟应保持同步。锁约束本应用的启动流程，无法阻止有操作系统权限的人直接读取本地目录。服务使用角色令牌，未实现逐人账号及权限体系。

## AI、HTTP、CLI、MCP

AI 默认关闭。可在 PowerShell 临时生成仅当前进程树使用的随机令牌，启动服务前设置。使用密钥管理工具将同一令牌提供给获准的客户端，不要放在源码、聊天或公开配置中。服务已运行时需重启才能变更。

```powershell
$env:ICEPORT_AI_TOKEN = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
pnpm ice:start
```

本机服务监听 `127.0.0.1:47651`。从拥有同一 AI 令牌的客户端运行 `pnpm ice:cli list`，或使用以下请求。

```powershell
$headers = @{Authorization = "Bearer $env:ICEPORT_AI_TOKEN"}
$uri = 'http://127.0.0.1:47651/v1/command'
Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -ContentType 'application/json' -Body '{"op":"list"}'
```

| 操作 | 命令体 |
|---|---|
| 列出独立分区 | `{"op":"list"}` |
| 创建 | `{"op":"save","profile":{"name":"资料整理"}}` |
| 更新 | `{"op":"save","id":"<UUID>","profile":{"name":"新名称","group":"","locale":"zh-CN","zone":"Asia/Shanghai","width":1440,"height":900,"node":"","rev":1}}` |
| 启动 | `{"op":"start","id":"<UUID>","rev":1}` |
| 停止 | `{"op":"stop","id":"<UUID>"}` |

更新使用当前版本和完整字段。保留既有绑定时要提供原 `node` 别名。AI 可调整空闲分区配置，包括出口别名。AI 无权强制解锁、修改共享策略、读取网页地址和连接密钥，或停止手动启动的实例。请只向可信客户端提供 AI 令牌。

CLI 还支持 `pnpm ice:cli start <UUID> <版本>`、`pnpm ice:cli stop <UUID>`、`pnpm ice:cli save <UUID或-> <JSON>`。MCP 客户端使用 `node` 执行项目绝对路径的 `studio/client.mjs`，第二个参数为 `mcp`，通过环境注入同一 AI 令牌。管理台可复制配置模板。提供 `iceport_list`、`iceport_save`、`iceport_start`、`iceport_stop`，MCP 创建和修改都需完整字段，创建传 `rev: 0`。

## 重新构建和验收

项目使用 Node.js 22+、pnpm、Playwright Chromium、系统 Edge 和 Rust 工具链。IceCore 源码单独维护在 [IceFlow](https://github.com/HlONGlin/IceFlow)，请检查其许可后克隆，并将 `ICECORE_DIR` 设为 `native/icecore`。

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm ice:native
pnpm ice:package
$env:ICEPORT_TEST_EDGE = '1'
pnpm ice:test
pnpm ice:install
pnpm ice:test:native
pnpm ice:uninstall
```

- `pnpm ice:build` 仅生成中文扩展。`pnpm ice:package` 在 Windows 重新构建并生成 `.output/iceport/IcePort-Edge.zip` 和 SHA-256 文件。修改代码后重新构建并在 Edge 扩展页点刷新。
- `pnpm ice:native` 构建本机连接器和 IceCore 进程。`pnpm ice:install` 仅注册，`pnpm ice:desk` 仅启动。启动脚本只自动补齐缺失的产物。
- 2026 年 12 月 16 日本机验收通过 19 项 IcePort 自动化测试及单独 1 项 Windows Edge 原生连接测试。覆盖实际 MV3 页面、独立窗口、链接交接、配置导入导出、双客户端争锁、续租失效、损坏文件、写入回滚、HTTP、CLI、MCP，以及 Edge 经 IceCore 连接本机模拟 HTTP 上游。测试未接入公网代理或部署远程生产服务。弹窗和侧栏按扩展页面在无头 Edge 中验证，未人工操作日常浏览器工具栏。
- `pnpm typecheck`、`pnpm lint` 和新增代码格式检查通过。`pnpm exec vitest run --exclude "bridge/**"` 通过 954 项。全量 `pnpm test` 中原有 `bridge/src` 的 Unix 套接字、权限和平台路径用例在 Windows 仍有 24 项失败及 5 个错误，1111 项通过。Windows 版独立窗口使用本项目新增的原生连接器。

## NAS IceCore、文件和 AI

Linux 云端提供按分区绑定 IceCore 出口、可选 IP 核验和分区文件传输。管理员可以通过 NAS 网页授权 AI 对指定分区进行配置调整和启停。已有 CLI 与 MCP 通过 `ICEPORT_NAS_URL` 选择 NAS 服务，沿用独立的 AI 令牌。配置步骤见 [NAS 部署指南](server/NAS.md)。

## NAS 开发检查

在根目录安装项目依赖后运行 `npm ci --prefix studio/server/cloud --ignore-scripts` 安装云端开发依赖。部署包内的镜像会自行安装这部分依赖。生成完整 NAS 包时，`ICECORE_DIR` 需指向兼容的独立 IceCore crate，包内仅复制编译所用源码和工作区的依赖锁。运行 `pnpm ice:package` 后用 `pnpm ice:test` 验证桌面与配置服务。另行运行 `pnpm ice:test:cloud` 可解压 NAS 包并启动独立 Docker Compose 测试项目，使用临时浏览器测试画面、输入、独占、重连、停止和设置持久化，以及真实 IceCore 出站、IP 核验失败、AI 独占与接管、文件传输。测试结束清理临时项目。
