# IcePort 中文安装指南

**[下载 Edge 扩展 ZIP](https://github.com/HlONGlin/IcePort/releases/latest/download/IcePort-Edge.zip)** · [下载 SHA-256 校验文件](https://github.com/HlONGlin/IcePort/releases/latest/download/IcePort-Edge.zip.sha256) · [查看发布记录](https://github.com/HlONGlin/IcePort/releases)

适用于桌面版 Microsoft Edge。GitHub 提供离线扩展包，下载后需要在 Edge 中手动加载。仅使用 NAS 云端浏览器时，可直接访问你部署的管理台。

## 安装扩展

1. 将 `IcePort-Edge.zip` 解压到固定位置，例如 `D:\Apps\IcePort-Edge`。打开文件夹，确认能看到 `manifest.json`。
2. 将 `edge://extensions/` 复制到 Edge 地址栏，按 Enter。打开「开发人员模式」。
3. 点「加载解压缩的扩展」，选择上一步包含清单文件的目录。请保留该目录，Edge 每次启动都需要读取它。
4. 在扩展列表确认出现「IcePort Studio · 分区管理」。扩展 ID 应为 `opjklnjipmggipfjooamgbicgobojbpk`。
5. 从工具栏的扩展菜单打开 IcePort，进入「管理台」，新建一个轻量分区试用。

扩展申请所有网站访问、调试器和本机通信等权限。建议先在单独的 Edge 配置中试用，并停用同一配置中的其他 SplitSession 副本。

## 校验下载

Windows 用户可以在下载目录打开 PowerShell，运行以下命令，将输出的哈希值与同一版本的校验文件逐字比较。如果不一致，请停止安装。

```powershell
Get-FileHash -Algorithm SHA256 .\IcePort-Edge.zip
```

## 接入 NAS 或独立窗口

- **接入 NAS**　先按 [NAS 部署指南](https://github.com/HlONGlin/IcePort/blob/main/studio/server/NAS.md) 启动服务。打开扩展的「数据中心 → NAS 网页管理台」，填写自己的 HTTPS 根地址。使用 SSH 转发时可填 `http://127.0.0.1:47652`。在管理台登录后选择「云端打开」。
- **使用独立窗口**　按 [Windows 手册](https://github.com/HlONGlin/IcePort/blob/main/studio/README.md) 构建并启动本机连接器。扩展 ZIP 只包含浏览器扩展。即使显示本机服务离线，仍可使用轻量分区。

## 更新与排查

- **更新**　先保存工作，将新版解压到原安装目录，在扩展管理页点击 IcePort 的「重新加载」。卸载扩展可能会清除轻量分区数据。
- **找不到清单文件**　检查所选目录是否多套了一层文件夹，确认其中直接包含 `manifest.json`。
- **无法打开开发人员模式**　受组织管理的设备可能限制安装扩展，请联系管理员。
- **NAS 地址被拒绝**　快捷入口接受 HTTP 和 HTTPS 根地址，可带端口。移除路径、参数、片段和凭据。远程 HTTP 每次打开都需确认，切勿输入令牌。需要登录时请使用 HTTPS 或 SSH 本机转发。此设置不改变同步、AI 或云桌面的安全要求。
