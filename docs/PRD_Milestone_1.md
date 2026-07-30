# SmartVal ONLYOFFICE 文档中心改造 PRD

Milestone：M1，从 TipTap 富文本迁移到 DOCX 文档主稿
版本：V1.0
日期：2026-06-28

## 1. 目标

Milestone 1 的目标是让 SmartVal 具备安全的 DOCX 报告主稿能力：

- 首次进入报告页，根据数据容器生成 `report.docx` 初稿。
- 后续进入报告页，直接打开已有 `report.docx`。
- 用户可以通过 ONLYOFFICE 在线编辑和保存 DOCX。
- 数据变化时，不自动覆盖人工主稿。
- 右侧数据货架只读展示数据容器字段，便于估价师复核。

## 2. 本期范围

本期必须完成：

1. ONLYOFFICE config/file/callback 基础接口。
2. `ensureOnlyOfficeReport(project)` 首次生成与主稿保护逻辑。
3. 本地 DOCX 文件存储结构。
4. 报告页从 TipTap 切换到 ONLYOFFICE。
5. 右侧 DataSourcePanel 恢复为只读数据货架。
6. `buildReportData(project)` 四轨输出：flat、structured、fields、tables。
7. `displayType` 防止文本编号被金额化。
8. 老项目无 `report.docx` 时可自动生成。
9. 构建通过，核心闭环可验收。

## 3. 本期不做

Milestone 1 明确不做：

- AI 写报告或 AI 改 Word。
- 审批流、批注流转、多角色高级权限。
- Excel 深度替换 FortuneSheet。
- 完整模板中心。
- MinIO/OSS 迁移。
- Word 局部书签刷新。
- 自动合并新草稿到主稿。
- 自动解析 DOCX 回写数据库。

上述事项进入 `ROADMAP.md`，不得混入 M1 代码。

## 4. 核心用户故事

### US1 首次进入报告页

估价师第一次进入项目报告页时，系统检测没有 `report.docx`，自动根据数据容器生成初稿，并用 ONLYOFFICE 打开。

验收：本地项目文档目录出现 `report.docx`，ONLYOFFICE 能打开。

### US2 编辑并保存报告

估价师在 ONLYOFFICE 中修改文字后，系统通过 callback 保存最新 DOCX。再次打开时，修改内容还在。

验收：callback 只在 `status === 2` 或 `status === 6` 时下载 payload.url 并写回 `report.docx`，返回 `{ "error": 0 }`。

### US3 数据变化不覆盖主稿

估价师手工精修 `report.docx` 后，回到测算页调整数据。再次进入报告页时，系统不能覆盖主稿，只提示数据已变化。

验收：`report.docx` 不被重建，用户手改内容保留。

### US4 生成最新草稿副本

数据变化后，用户可主动生成最新数据草稿。该操作必须写入 `Generated/`，不得覆盖 `report.docx`。

验收：新草稿存在，主稿不变。

### US5 右侧只读数据货架

估价师编辑 Word 时，右侧可以查看基础信息、比较法、估价结论等字段。

验收：右侧面板只读，不再执行 TipTap 插入命令。

## 5. 数据规则

`buildReportData(project)` 输出：

```ts
interface IntegratedReportData {
  flat: Record<string, string | number | null>;
  structured: unknown;
  fields: ReportFieldMeta[];
  tables: Record<string, ReportTableData>;
}
```

字段进入货架必须通过 `addField`，表格进入货架必须通过 `addTable`。

`displayType` 规则：

- `text`：证号、编号、电话、自定义字段，原样显示。
- `amount`：金额，可万元/大写/千分位。
- `area`：面积，不转万元。
- `number`：普通数值。
- `date`：中文日期。
- `percent`：百分比。

基础信息自定义项必须强制为 `text`。

## 6. 文件规则

`report.docx` 是人工主稿。

- 初次不存在时生成。
- 已存在时不重新生成。
- callback 保存时覆盖它。
- 数据变化不得覆盖它。

系统生成的新数据草稿进入 `Generated/`。
历史版本预留 `Versions/`。
模板预留 `Templates/`。

## 7. Capability 计划

### C1 Document Infrastructure

完成后端文档基础设施：文件目录、看门人逻辑、config/file/callback、四轨数据输出检查。

### C2 Document Workspace

完成前端工作台：ONLYOFFICE 编辑区 + 右侧只读数据货架。

### C3 Document Safety

完成数据变化提示、生成草稿副本、人工主稿保护验收。

## 8. 完成定义

M1 完成必须满足：

1. 首次进入生成 `report.docx`。
2. 再次进入不覆盖 `report.docx`。
3. ONLYOFFICE 能打开、编辑、保存。
4. callback 能写回文件。
5. 用户手改内容重新打开仍存在。
6. 修改测算数据后不覆盖主稿。
7. 用户可生成新草稿副本。
8. 右侧数据货架只读可用。
9. 产权证号 `11221` 原样显示为 `11221`。
10. 用户看不到 TipTap 报告编辑器。
11. `npm run build` 通过。
