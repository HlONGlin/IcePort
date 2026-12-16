# IcePort 分区元数据服务端

[Linux NAS 网页管理台与 Docker 部署指南](NAS.md)

配置服务基于 Node.js 内置模块，Linux 请使用带内置 SQLite 的 Node.js 24。配置服务只保存分区配置白名单、租约元数据与审计日志。可选的 NAS 私人浏览器通过 `sh setup.sh --cloud` 启动，Firefox 在单独的 `browsers/` 目录保存档案，网页配置 API 不能读写该档案。默认只监听 `127.0.0.1`。独立启动时可用 `ICEPORT_HOST` 指定监听 IP，根路径提供网页，`/healthz` 用于健康检查。嵌入桌面端时默认不提供网页。

## 启动

为普通访问者和管理员分别设置至少 32 字符的访问密钥。服务默认监听端口 `47652`，数据目录默认为当前工作目录下的 `.iceport-data`。

```powershell
$env:ICEPORT_TOKEN = '替换为至少32字符的普通访问令牌'
$env:ICEPORT_ADMIN_TOKEN = '替换为至少32字符的独立管理员令牌'
$env:ICEPORT_PORT = '47652'
$env:ICEPORT_DATA = 'E:\IcePort\metadata'
node studio/server/main.mjs
```

也可以在本机 Node 服务中嵌入。`port: 0` 会分配动态端口，返回的对象是已开始监听的 `http.Server`。关闭该实例并等待关闭回调后，数据目录锁会释放。

```js
import { startServer } from './studio/server/main.mjs';

const server = await startServer({
  port: 0,
  data: './iceport-metadata',
  token: process.env.ICEPORT_TOKEN,
  adminToken: process.env.ICEPORT_ADMIN_TOKEN,
});

console.log(server.address());
server.close();
```

`startServer` 的选项分别对应 `ICEPORT_PORT`、`ICEPORT_DATA`、`ICEPORT_TOKEN` 和 `ICEPORT_ADMIN_TOKEN`。未传入的选项读取同名环境变量。两种令牌都必须有效，服务才会启动。

## HTTP 接口

所有 `/v1` 请求都需要 `Authorization: Bearer <token>`。成功和错误响应均为 JSON，错误响应使用 `{ "error": "中文说明" }`。普通令牌可读写分区配置和租约。管理员令牌具有相同权限，并可修改共享策略、强制解除分区占用和读取审计日志。

### 分区配置

`GET /v1/profiles` 返回 `{ "profiles": [...], "admin": true|false, "cloud": true|false }`。每个分区包含 `id`、`name`、`group`、`node`、`locale`、`zone`、`width`、`height`、`rev`、`shared` 和 `holders`。持有者条目包含 `device` 和毫秒时间戳 `expiresAt`。

`PUT /v1/profiles/:id` 新建或更新分区。ID 必须是标准小写 UUID。请求体必须恰好包含 `name`、`group`、`node`、`locale`、`zone`、`width`、`height`、`rev`。新建传 `rev: 0`，成功后服务端版本为 `rev: 1`。更新时传入当前版本，成功后版本递增。被租约占用时不能修改。

`name`、`group`、`node`、`locale`、`zone` 字段最多 64 个字符。`group` 和 `node` 可为空。`node` 只接受本地出口别名或空字符串。宽度范围为 800–3840，高度范围为 600–2160。语言区域和时区必须有效，例如 `zh-CN` 与 `Asia/Shanghai`。

### NAS 管理接口

- `GET /v1/system` 仅管理员可用，返回服务运行时间、磁盘、分区和租约统计，云模式还包括浏览器运行状态。
- `PUT /v1/system/browser` 仅云模式管理员可用，接收 `{"limit":1,"idle":15}`。并发数不能超过部署上限或低于当前运行数，空闲保留时间为 1 至 1440 分钟。
- `POST /v1/catalog` 仅管理员可用，接受 `{"format":"iceport-catalog-v1","profiles":[...]}`。条目只含 name、group、node、locale、zone、width、height。成功返回 201 和新增数量。总量超限或任何一条不合法都不会写入。
- 网页中的私人浏览器通道只向持有独占租约的管理员提供，不能连接共享或绑定本机节点的分区。停止浏览器和强制解锁均会断开当前画面。

### NAS AI 操作

`POST /v1/command` 使用 `ICEPORT_AI_TOKEN` 作为 Bearer 令牌。管理台启用浏览器服务并配置令牌后可以调用。

| op | 请求字段 | 操作 |
| --- | --- | --- |
| list | 无 | 列出分区配置、版本、授权和占用 |
| status | 无 | 查询运行中的浏览器 |
| save | profile、可选 id | 创建分区或完整更新已授权的现有分区配置 |
| start | id、rev | 按当前版本启动获授权的独占分区 |
| stop | id | 停止由 AI 启动且尚未被管理员接管的分区 |

`save` 创建传 `profile.rev: 0`，更新用当前版本。现有分区的出口绑定由管理台或配置客户端修改。`POST /v1/profiles/:id/automation` 仅管理员可用，请求体为 `{"enabled":true,"page":""}`。`page` 可填写由管理员批准的 HTTPS 启动页。页面自动打开只发生在 AI 启动新窗口时。启动和停止遵循独占锁，完成后归还锁。AI 工具只返回结构化管理信息。

### NAS 出口与文件

- `GET /v1/nodes` 列出 NAS 已配置出口的别名、协议和预期 IP。`POST /v1/nodes` 保存 `{"op":"save","item":{"name":"别名","outbound":{...},"expectedIP":"","check":""}}` 或移除 `{"op":"remove","name":"别名"}`。两个接口只允许管理员使用。
- `GET /v1/profiles/:id/files` 列出当前远程浏览器的分区文件。`GET`、`PUT` 和 `DELETE` 可通过 `?name=文件名` 下载、上传和移除。上传为原始请求体，最大 32 MiB。操作需要管理员令牌、正在连接的远程画面及 `X-IcePort-Lease` 租约头。

### 租约

`POST /v1/profiles/:id/acquire` 请求体为 `{ "device": "设备标识", "rev": 1 }`，成功返回 `{ "lease": "...", "expiresAt": 0 }`。租约时长为 90 秒，创建和冲突判断会串行处理。

`POST /v1/profiles/:id/renew` 使用 `{ "lease": "..." }` 续期并返回 `{ "expiresAt": 0 }`。`POST /v1/profiles/:id/release` 使用同一请求体释放租约。令牌仅返回给持有者，落盘数据保存其哈希。

### 分区级策略与解除

`POST /v1/profiles/:id/policy` 仅修改指定分区的共享策略，请求体为 `{ "shared": true }` 或 `{ "shared": false }`，仅管理员可调用。共享模式允许不同设备同时持有该分区。独占模式下已有多名持有者时返回 HTTP 423。关闭共享时可以保留一名现有持有者，超过一名则返回 HTTP 423。

`POST /v1/profiles/:id/unlock` 请求体为 `{}`，仅管理员可调用。它只撤销指定分区的全部租约，并写入审计日志。

`GET /v1/logs` 仅管理员可调用，返回 `{ "logs": [{ "at": 0, "action": "...", "id": "...", "device": "..." }] }`。

## 存储与限制

状态以校验和封装并通过临时文件、文件同步和原子重命名持久化，同时保留上一份快照供损坏恢复。数据目录锁阻止同一目录被多个服务进程同时使用。服务会在租约过期后释放占用并记录审计项。批量导入上限为 1 MiB，其他请求 JSON 体上限为 64 KiB，最多保存 512 个分区、每个分区最多 64 个持有者和最近 1000 条审计日志。

## 测试

在仓库根目录运行：

```powershell
node --test studio/server/test/*.test.mjs
```

测试使用系统临时目录和动态回环端口，不会访问浏览器配置或真实分区数据。
