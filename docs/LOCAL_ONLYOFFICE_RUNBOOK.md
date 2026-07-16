# ONLYOFFICE 本地通电验收 Runbook

日期：2026-06-28
适用：SmartVal Milestone 1 本地开发验收

## 1. 前置条件

本机需要安装并启动 Docker Desktop。

当前开发工作区的 shell 环境没有检测到 `docker` 命令，因此容器启动需要在 Windows PowerShell、CMD 或 Docker Desktop 自带终端中执行。

## 2. .env.local 本地配置

请在 `.env.local` 中加入以下配置。生产环境必须更换密钥。

```env
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:8080
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
ONLYOFFICE_CALLBACK_SECRET=smartval-dev-onlyoffice-secret-change-in-production
```

说明：

- `NEXT_PUBLIC_ONLYOFFICE_DOCS_URL`：浏览器访问 ONLYOFFICE Docs 的地址。
- `ONLYOFFICE_PUBLIC_APP_URL`：ONLYOFFICE 容器回访 SmartVal Next.js 的地址。
- Windows Docker Desktop 中，容器内访问宿主机通常使用 `host.docker.internal`，不要使用容器内的 `localhost` 回访 Next.js。

## 3. 启动 ONLYOFFICE Docs 容器

为了同时兼容 CMD 和 PowerShell，不要把两条 Docker 命令用 `&` 连在一行。请分两步执行。

第一步：清理可能残留的同名容器。如果提示找不到容器，可以忽略。

```cmd
docker rm -f smartval-onlyoffice
```

第二步：启动 ONLYOFFICE Docs。

```cmd
docker run -d --name smartval-onlyoffice -p 8080:80 --restart=unless-stopped -e JWT_ENABLED=false onlyoffice/documentserver
```

说明：

- 使用 `8080:80`，避免占用本机 80 端口。
- Milestone 1 当前使用 SmartVal 自己的 `access` 签名保护 file/callback，先关闭 ONLYOFFICE 内置 JWT，避免两套签名机制同时干扰本地验收。
- 后续生产环境再统一接 ONLYOFFICE JWT。

## 4. 启动 SmartVal

在项目根目录执行：

```cmd
npm.cmd run dev
```

浏览器打开：

```text
http://localhost:3000
```

ONLYOFFICE 欢迎页检查：

```text
http://localhost:8080
```

## 5. DoD 验收步骤

### A. 首次进入

进入一个没有报告文件的项目报告页。

期望：

```text
data/documents/default/{projectId}/report.docx
```

被自动生成，页面中间打开 ONLYOFFICE，右侧显示数据货架。

### B. 文本编号不污染

在右侧货架检查不动产权证号、项目编号、联系电话等字段。

期望：

```text
11221 -> 11221
```

不能显示为：

```text
1.12万
```

### C. 真实存盘

在 ONLYOFFICE Word 中修改一句话，等待 10-15 秒或关闭页面。

期望：

- `report.docx` 修改时间更新。
- 重新进入页面后，手工修改内容仍存在。

### D. 主稿保护

回到测算页或基础信息页修改数据，再进入报告页。

期望：

- `report.docx` 不被重新生成。
- 用户手工修改过的文字仍存在。
- 如需最新数据，只能点“生成最新草稿”，草稿进入 `Generated/`。

## 6. 常见问题

### ONLYOFFICE 显示 Download failed

优先检查 `.env.local`：

```env
ONLYOFFICE_PUBLIC_APP_URL=http://host.docker.internal:3000
```

不要写成：

```env
ONLYOFFICE_PUBLIC_APP_URL=http://localhost:3000
```

因为容器里的 `localhost` 指的是容器自己，不是 Windows 宿主机。

### 端口 8080 被占用

改用其他端口，例如：

```cmd
docker run -d --name smartval-onlyoffice -p 8081:80 --restart=unless-stopped -e JWT_ENABLED=false onlyoffice/documentserver
```

同时修改：

```env
NEXT_PUBLIC_ONLYOFFICE_DOCS_URL=http://localhost:8081
```
