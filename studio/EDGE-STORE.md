# IcePort Studio · 分区管理

## 商店简介

在 Edge 里按工作、学习和个人用途组织浏览会话。通过工具栏、侧边栏或管理台创建轻量分区，为常用网站指定分区，在多个任务之间切换。需要在普通标签页查看某个页面时，可先核对目标网址，再打开移除参数的页面。

轻量分区无需账号或额外服务。可选的 NAS 入口用于打开你部署的管理台。独立窗口和协作锁需要另行配置 Windows 本机连接器或自建服务。轻量分区不能替代完整浏览器档案隔离。商店版不含调试器控制功能。

## 提交资料

- 简体中文，生产力工具，公开发布。上传 IcePort-Store.zip，另附 logo.png、manager.png 和 nas.png。
- [项目主页](https://github.com/HlONGlin/IcePort) · [隐私说明](https://github.com/HlONGlin/IcePort/blob/main/PRIVACY.md) · [支持](https://github.com/HlONGlin/IcePort/issues)
- 单一用途为在 Edge 中管理独立的浏览会话。扩展代码随包提供。自建网页在普通标签中打开。
- 处理浏览历史、站点数据、身份验证信息及网页内容，涉及可选的本机和自建服务传输。提交人应核对隐私声明和实际部署，按后台问题逐项确认。

## 权限用途

| 权限 | 使用场景 |
| --- | --- |
| 所有网址、webRequest、declarativeNetRequest | 用户可选择任意普通网站。观察站点请求和响应并应用会话隔离规则 |
| scripting | 在分区页面中隔离网页存储和 Cookie 访问 |
| tabs、tabGroups、webNavigation | 管理标签、分组、导航和域名归属 |
| storage、sessions | 保存配置并恢复标签与分区的关联 |
| browsingData | 按用户操作清理站点数据 |
| alarms | 定期维护会话状态 |
| sidePanel | 在浏览器侧栏管理分区 |
| nativeMessaging，选用 | 经授权与用户安装的本机服务通信 |

## 审核步骤

安装后打开工具栏，创建两个轻量分区，分别打开 https://example.org 并在侧栏查看归属。打开管理台的数据中心，填写 https://example.org 测试普通快捷入口，清空后保存即可移除。测试这些功能无需登录或本机服务。可选连接器部署见 [中文说明](https://github.com/HlONGlin/IcePort/blob/main/studio/README.md)。

## 构建与扩展 ID

Windows 运行 `pnpm ice:store`，输出位于 `.output/iceport-store`。设置 `ICEPORT_TEST_STORE=1` 和 `ICEPORT_TEST_EDGE=1`，运行 `node --test studio/tests/extension.test.mjs` 测试。

商店分配 ID 后，在 Windows PowerShell 设置 `$env:ICEPORT_EXTENSION_ID = '商店分配的32位ID'`，再执行 `pnpm ice:install`。在数据中心点“授权并重新连接”。仅注册一个可信 ID。使用 NAS 的“在 Edge 打开”时，在部署目录 .env 设置同一个 ICEPORT_EXTENSION_ID 并重新创建服务容器。留空时使用开发者版 ID。两种安装方式的扩展本地存储独立。
