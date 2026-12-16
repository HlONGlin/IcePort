# IcePort 中文 NAS 管理台

在自己的 Linux NAS 上运行管理台和私人 Firefox。可以用电脑或手机访问管理台，在 Edge 里直接操作 NAS 的窗口。跨设备使用时选择同一个分区，点“云端打开”或“继续使用”。只使用这个入口无需安装扩展和本机连接器。

| 入口 | 浏览器在哪里运行 | 适用场景 |
| --- | --- | --- |
| 云端打开、继续使用 | NAS 的 Firefox ESR | 本人在不同设备接续工作，使用同一个 NAS 浏览器档案 |
| 在 Edge 打开 | Windows 电脑上的独立 Edge | 使用这台 Windows 电脑的 Edge 档案与本机节点，需要扩展和本机服务 |
| 网页调用、仅调用配置 | 只占用分区配置 | 查看、下载、归还使用权，适用于普通用户和配置管理 |

## 安装并首次打开

1. 在有 Docker 和 Compose v2 的 Linux NAS 上准备本机磁盘目录，例如 `/volume1/docker/iceport`。解压 `IcePort-NAS.tar.gz` 或 ZIP，确认能看到 `setup.sh`、`compose.yaml`、`compose.cloud.yaml`、`web`、`cloud`。首次构建需要从容器镜像仓库、Debian、crates.io 和 npm 下载依赖，并在容器内编译 IceCore，预留几分钟及足够磁盘空间。已在 Linux x86-64 容器验证。ARM NAS 还需实机验证。

2. 在该目录运行以下命令。用有权使用 Docker 的账号操作。首次执行生成 `.env` 中的两枚独立随机令牌，并创建 `data/` 和 `browsers/`。再次执行会保留已有数据。

```sh
cd /volume1/docker/iceport
sh setup.sh --cloud
docker compose -f compose.yaml -f compose.cloud.yaml ps
```

3. 两个服务均健康后，先用 SSH 转发试用。在自己的电脑上保持以下命令运行，把用户名和 NAS 地址换成自己的值。

```sh
ssh -N -L 47652:127.0.0.1:47652 用户名@NAS地址
```

4. 用 Edge 打开 `http://127.0.0.1:47652`。在 NAS 本机查看 `.env`，使用 **ICEPORT_ADMIN_TOKEN** 进入管理台。选择“新建分区”，填写名称，出口别名留空，保持单人独占。点“云端打开”，在出现的 Firefox 内手动访问网站并按网站要求登录。网站可能要求再次验证。没有测试真实账号或保证网站登录的有效期。

5. 切换设备时先点“暂离”，在另一台自己的设备上访问同一管理台，用管理员令牌选择原分区。暂离释放使用权并短时保留窗口，默认约 15 分钟。停止浏览器或达到空闲时间后释放内存，档案继续保存在 NAS。重开后标签页恢复由 Firefox 决定，先保存未提交的内容。关闭管理台或断网时，使用权最长约 90 秒到期。

### 长期访问

将独立 HTTPS 域名的根路径反向代理到 NAS 主机的 `http://127.0.0.1:47652`，客户端须信任证书。仅允许局域网或自用 VPN 访问。反向代理运行在另一个容器时，应使用它能访问的 NAS 私网地址并限制来源。请勿公开明文端口、数据目录、令牌或容器管理接口。

反向代理保留原始 Host（含非默认端口）、Origin 和 Authorization。为 `/desktop` 开启 WebSocket 升级，透传 Upgrade、Connection、Sec-WebSocket-Protocol，关闭缓存，超时设为至少 90 秒。日志中不要记录授权头、协议头、请求正文和屏幕内容。命令行示例适用于已配置 HTTPS 的 Nginx 站点，在 `http` 块中加入 map，在对应 server 块中加入 location。

```nginx
map $http_upgrade $iceport_connection {
    default upgrade;
    '' close;
}

# 下方内容放入 HTTPS server 块
location / {
    proxy_pass http://127.0.0.1:47652;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $iceport_connection;
    client_max_body_size 32m;
    proxy_read_timeout 130s;
    proxy_cache off;
}
```

### 其他部署方式

- 只运行配置管理台时用 `sh setup.sh`，仅使用 `compose.yaml`。这种模式没有云端浏览器。旧版升级前先备份，保留原项目目录和项目名，解压新版程序并运行 `sh setup.sh --cloud`。
- 使用 NAS 的容器管理界面时，可先执行 `sh setup.sh --init-cloud` 初始化，再按顺序加载两个 Compose 文件。管理器只支持单个 Compose 文件时请用终端安装。手工部署可复制 `.env.example` 为 `.env`，分别运行两次 `openssl rand -hex 32` 生成不同的令牌，创建上面的两个目录并设置属主。
- 直接运行 Node.js 24 可启动配置版。在部署目录准备好令牌后运行 `ICEPORT_DATA=./data node --env-file=.env main.mjs`。直接启动时监听 IP 变量为 `ICEPORT_HOST`，默认仅回环地址。

## 日常管理

- 分区列表支持搜索与分组、占用状态筛选。详情可编辑、复制配置、查看持有设备、修改共享策略和强制解锁。被占用时不能编辑。暂离后修改配置会在下次打开时重启该分区的浏览器。
- “设备与锁”显示持有者和到期时间。网页每 15 秒续租。强制解锁会断开远程画面，本地独立窗口会在下次检查时停止。共享只适用于配置，多人共享的分区无法使用私人浏览器。
- “运行状态”展示数据盘容量和浏览器列表，可停止暂离中的窗口。“浏览器设置”可调整同时运行数量和空闲保留时间。配置立即生效，保存在 `browsers/.settings.json`。降低并发数前请先停止多余浏览器。
- “出口分配”管理 NAS IceCore 节点及分区绑定。留空的分区使用 NAS 系统网络。绑定节点的分区经该节点访问。
- “备份配置”下载全部分区的配置 JSON。“导入配置”可导入单个配置，管理员还可预览并批量导入。批量导入先校验全部记录，再创建独占分区，同名也生成新编号。文件不含浏览器档案、锁、密钥或共享状态。
- Edge 扩展的“数据中心 → NAS 网页管理台”可以保存管理台根地址，弹窗和侧边栏点 NAS 就能打开。该快捷入口仅保存地址。使用“在 Edge 打开”还需在 Windows 启动本机服务，在“数据中心 → 切换服务”连接同一 NAS，归还已有网页调用后在扩展确认页启动。
- 远程桌面提供键鼠、全屏、适应窗口、实际尺寸、重连和输入文字。点击画面上方“分区文件”可上传、下载或移除文件。上传单件最大 32 MiB。Firefox 下载自动保存到该目录。用浏览器文件选择框访问 `/browsers/<分区编号>/files`。分区文件跟随原档案持久化。

## Linux IceCore 出口

1. 在“出口分配 → 保存 NAS 出口”填写别名及单个 IceCore 出站 JSON。支持 HTTP、SOCKS5、Shadowsocks、Trojan、VMess 和 VLESS。Windows 节点的出站 JSON 可用相同格式录入。示例中的域名与端口应替换为你的代理。

   ```json
   {"type":"http","server":"proxy.example.com","port":3128}
   ```

2. 如需锁定公网 IP，同时填写“预期出口 IP”和返回纯文本 IP 的 HTTPS 地址。启动、重新连接以及运行期间约每两分钟通过 IceCore 核验。节点缺失、内核退出或核验失败会阻止启动或关闭窗口。Firefox 的分区代理设置锁定。内核以单一出站模式在浏览器容器内监听回环地址。
3. 编辑分区并填入同一别名，再点“云端打开”。修改正在使用的节点需先停止其浏览器。节点配置含连接信息，保存在 NAS 的 `browsers/.nodes.json`，分区配置备份只含别名。

## AI 接口与管理台授权

在 NAS 的 `.env` 填入独立的 `ICEPORT_AI_TOKEN`。可用 `openssl rand -hex 32` 生成。运行 `sh setup.sh --cloud` 应用。进入分区详情，点“授权 AI”，可同时设置一个首次启动时打开的 HTTPS 页面。每个分区单独授权。AI 可以新建配置，已有分区的修改和启动由授权控制。AI 启动时临时持有独占锁，成功后自动归还，管理员可以点“继续使用”接管。管理员接管后窗口由管理员停止。

AI 接口适合查询配置和状态、创建或修改分区、启动及停止 AI 窗口。可选启动页由管理员填写。私人页面内容、浏览器键鼠、文件、节点密钥、强制解锁和访问令牌不经 AI 接口提供。授权和启动、停止操作进入审计。端点及请求字段见 [接口说明](README.md)。

部署包附独立 CLI，可以在可访问管理台的机器上用 Node.js 24 运行。以下是本机 SSH 转发的地址示例，令牌请通过进程环境注入。

```sh
export ICEPORT_NAS_URL=http://127.0.0.1:47652
node nas-client.mjs list
node nas-client.mjs status
node nas-client.mjs start 分区UUID 1
node nas-client.mjs stop 分区UUID
```

MCP 客户端启动 `node /项目绝对路径/studio/client.mjs mcp`。在 MCP 客户端的进程环境里设置同一 `ICEPORT_NAS_URL` 和 `ICEPORT_AI_TOKEN`，运行前先安装项目依赖。支持 `iceport_list`、`iceport_status`、`iceport_save`、`iceport_start` 和 `iceport_stop`，通过 NAS HTTPS 或 SSH 转发工作。

## 数据和权限

本服务适用于一个可信所有者，角色通过令牌区分。**拿到管理员令牌的人可操作你的全部私人浏览器。** 不要将管理令牌交给他人、扩展自动化或 AI。普通令牌也具有读写配置和申请锁的能力，仅用于可信客户端。配置锁限制调用和编辑，不能阻止已授权的客户端查看配置列表。

`data/` 保存配置、版本、使用策略、租约和审计。每个 NAS 分区使用独立的 `browsers/<编号>/firefox` 持久目录。浏览器容器使用同一系统用户，分区之间没有独立虚拟机级别的安全边界。应在可信网络中部署，限制容器对敏感内网服务的访问。网页只提供管理员画面和输入通道，不提供档案导出。网站数据留在原浏览器，本机 Edge 仍使用自己的数据。停止浏览器不会清除网站数据。令牌和磁盘数据需要依靠 NAS 权限、磁盘加密和安全备份保护。

| 环境变量 | 默认值和作用 |
| --- | --- |
| ICEPORT_BIND、ICEPORT_PORT | 127.0.0.1、47652 |
| ICEPORT_UID、ICEPORT_GID | 首次安装取当前用户，root 安装默认 1000、1000。两个服务使用相同的非特权 UID 和 GID |
| ICEPORT_TOKEN、ICEPORT_ADMIN_TOKEN | 普通和管理员令牌，须不同且至少 32 个字符 |
| ICEPORT_AI_TOKEN | 可选，独立 AI 令牌。至少 32 个字符，须区别于普通及管理员令牌 |
| ICEPORT_MAX_BROWSERS | 默认 2，部署上限 1 到 8，网页只能在上限内调整 |
| ICEPORT_IDLE_MINUTES | 默认 15，范围 1 到 1440，保存网页设置后优先使用网页值 |
| ICEPORT_BROWSER_MEMORY | 浏览器容器总内存上限，默认 3g。内存紧张时先把并发调到 1 |

## 维护与排查

```sh
docker compose -f compose.yaml -f compose.cloud.yaml logs --tail 60
docker compose -f compose.yaml -f compose.cloud.yaml stop
# 维护完成后重新构建并启动
sh setup.sh --cloud
```

- 备份前先保存工作并停止两个服务，使用 NAS 的受保护快照同时覆盖 `data` 和 `browsers`，另行保管 `.env`。恢复时停止服务、保留已有副本并恢复同一时间点的数据。不要让多个实例共写同一数据目录，避免使用 SMB 或 NFS 作为运行目录。主文件为 `state.json`，上一份快照为 `state.json.bak`。损坏的主文件不会被静默重置。
- 变更 UID 或 GID 后，确认数据目录及已有文件的属主和权限同步更新，程序目录可读。先关闭服务，执行 `docker compose -f compose.yaml -f compose.cloud.yaml down -v` 移除只用于进程间通信的临时卷，再重建。此命令仅适用于随包提供的 Compose 文件，额外挂载的卷请另行确认。
- 登录后没有“云端打开”时，检查管理员角色、浏览器服务健康、分区独占状态和出口别名。能打开管理台却无法显示画面时，先用 SSH 转发验证，再检查证书、反向代理的 Host 和 WebSocket。健康端点为 `/healthz`。
- 从源码重新生成 NAS 安装包时，克隆 [IceFlow](https://github.com/HlONGlin/IceFlow)，检查其许可后设置 `ICECORE_DIR` 指向 `native/icecore`，再运行 `pnpm ice:nas`。生成的安装包已包含编译所需的 IceCore 源码，NAS 安装时使用包内源码。
- 定期更新时，先备份并在维护窗口运行 `docker compose -f compose.yaml -f compose.cloud.yaml build --pull --no-cache`，然后执行安装命令。浏览器镜像包含 Firefox ESR，网页镜像使用 noVNC（MPL-2.0）和 ws（MIT），依赖版本见 cloud/package-lock.json。
