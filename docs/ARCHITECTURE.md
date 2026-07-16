# SmartVal ONLYOFFICE 文档中心架构

日期：2026-06-28
适用范围：Milestone 1

## 1. 总体数据流

```text
数据容器 buildReportData(project)
        ↓
首次生成 DOCX 初稿 ensureOnlyOfficeReport(project)
        ↓
report.docx 人工主稿
        ↓
ONLYOFFICE 在线编辑
        ↓
callback 下载最新文件并保存
```

数据变化后的流程：

```text
测算数据变化
        ↓
检测 report.docx 已存在
        ↓
不覆盖主稿
        ↓
提示用户数据已变化
        ↓
用户可生成 Generated/ 草稿副本
```

## 2. 文件系统结构

Milestone 1 使用本地文件系统保存 DOCX，数据库只保存元数据，不保存二进制文件。

```text
data/documents/
  default/
    {projectId}/
      report.docx
      Generated/
        draft-{timestamp}.docx
      Versions/
        v-{timestamp}.docx
      Templates/
```

当前可先使用 `default` 作为租户目录。后续如果要接 MinIO/OSS，只迁移文件存储适配层，不改变业务规则。

## 3. 文件角色

### report.docx

当前人工主稿。

- ONLYOFFICE 默认打开它。
- callback 保存时覆盖它。
- 数据变化不得覆盖它。
- 只在文件不存在时由系统生成。

### Generated/

系统根据最新数据重新生成的参考草稿。

- 用户主动触发。
- 不自动替换主稿。
- 用于人工对比和复制。

### Versions/

历史版本预留目录。

- Milestone 1 预留目录。
- 后续版本管理启用。

### Templates/

模板预留目录。

- Milestone 1 可使用代码生成初稿。
- 后续模板中心启用。

## 4. 后端模块

### src/lib/report-data.ts

负责输出四轨报告数据：

- `flat`：占位符替换。
- `structured`：结构化业务数据。
- `fields`：右侧只读数据货架元数据。
- `tables`：Word 原生表格数据。

### src/lib/onlyoffice-document-store.ts

负责文档文件路径、目录创建、读取、写入、首次生成和文档 key。

关键函数：

- `getOnlyOfficeReportPath(projectId)`
- `readOnlyOfficeReport(projectId)`
- `writeOnlyOfficeReport(projectId, bytes)`
- `ensureOnlyOfficeReport(project)`
- `getOnlyOfficeDocumentKey(projectId)`

### onlyoffice config route

`GET /api/projects/{id}/onlyoffice/config`

- 校验权限。
- 查询项目。
- 调用 `ensureOnlyOfficeReport(project)`。
- 返回 ONLYOFFICE config。

### onlyoffice file route

`GET /api/projects/{id}/onlyoffice/file`

- 返回 `report.docx` 二进制文件。
- 不触发覆盖。

### onlyoffice callback route

`POST /api/projects/{id}/onlyoffice/callback`

- 接收 ONLYOFFICE payload。
- 只处理 `status === 2` 或 `status === 6`。
- 从 `payload.url` 下载最新 DOCX。
- 写回 `report.docx`。
- 返回 `{ "error": 0 }`。

## 5. 文件生命周期状态机

```text
Missing
  │ 首次进入报告页
  ▼
GeneratedInitialDraft
  │ ONLYOFFICE 打开
  ▼
EditingMainReport
  │ callback 保存
  ▼
SavedMainReport
  │ 数据容器变化
  ▼
DataOutdatedWarning
  │ 用户主动生成草稿
  ▼
GeneratedReferenceDraft
```

禁止从 `DataOutdatedWarning` 直接覆盖 `SavedMainReport`。

## 6. 前端布局

```text
顶部工具栏
────────────────────────────────────
ONLYOFFICE DOCX 编辑器      右侧只读数据货架
```

右侧数据货架只读取 `buildReportData(project).fields`，不再接收 TipTap editor，也不执行插入命令。

## 7. 安全边界

Milestone 1 的最小安全边界：

- 用户权限校验由既有 auth/repository 完成。
- callback 只接受 ONLYOFFICE 的保存状态码。
- 后续可加入 JWT / access token。
- 当前重点是确保主稿不被自动覆盖。
