# SmartVal ONLYOFFICE M1 DoD Checklist

日期：2026-06-28

## 文档优先级检查

- [ ] 代码符合 `ADR-001_ONLYOFFICE_Transition.md`。
- [ ] 代码符合 `ARCHITECTURE.md`。
- [ ] 代码符合 `PRD_Milestone_1.md`。
- [ ] 超出 M1 范围的想法进入 `ROADMAP.md`，未直接写入代码。

## C1 Document Infrastructure

- [ ] 文件根目录使用 `data/documents/default/{projectId}/`。
- [ ] 项目目录自动创建 `Generated/`、`Versions/`、`Templates/`。
- [ ] 没有 `report.docx` 时，`ensureOnlyOfficeReport(project)` 生成初稿。
- [ ] 已有 `report.docx` 时，`ensureOnlyOfficeReport(project)` 不覆盖。
- [ ] `getOnlyOfficeDocumentKey(projectId)` 基于文件修改时间生成 key。
- [ ] `GET /onlyoffice/config` 会确保文件存在并返回 ONLYOFFICE config。
- [ ] `GET /onlyoffice/file` 返回 DOCX 二进制。
- [ ] `POST /onlyoffice/callback` 只处理 `status === 2` 和 `status === 6`。
- [ ] callback 使用 payload.url 下载文件。
- [ ] callback 成功返回 `{ "error": 0 }`。
- [ ] callback 失败返回 `{ "error": 1 }`。

## C2 Document Workspace

- [ ] 报告页不再出现 TipTap 富文本编辑器。
- [ ] 报告页加载 ONLYOFFICE 编辑器。
- [ ] 顶部工具栏可以返回项目、重新加载、下载 Word。
- [ ] 右侧展示只读数据货架。
- [ ] DataSourcePanel 不依赖 TipTap editor。
- [ ] DataSourcePanel 不执行插入、替换、光标命令。
- [ ] 数据货架按基础信息、比较法、估价结论、其他字段分组。

## C3 Document Safety

- [ ] 用户手动修改 `report.docx` 后，重新打开内容仍在。
- [ ] 修改基础信息后，`report.docx` 不被自动覆盖。
- [ ] 修改比较法数据后，`report.docx` 不被自动覆盖。
- [ ] 数据变化时只显示提示。
- [ ] 用户主动生成新草稿时写入 `Generated/`。
- [ ] 新草稿不替换 `report.docx`。

## 数据格式检查

- [ ] `buildReportData(project)` 输出 `flat`。
- [ ] `buildReportData(project)` 输出 `structured`。
- [ ] `buildReportData(project)` 输出 `fields`。
- [ ] `buildReportData(project)` 输出 `tables`。
- [ ] 字段通过 `addField` 注册。
- [ ] 表格通过 `addTable` 注册。
- [ ] 基础信息自定义字段 `displayType` 为 `text`。
- [ ] 产权证号 `11221` 显示为 `11221`，不是 `1.12万`。
- [ ] 项目编号、联系电话、图号、地号不被金额格式化。

## 最终 M1 验收

- [ ] `npm run build` 通过。
- [ ] 首次进入报告页生成 DOCX。
- [ ] ONLYOFFICE 能打开 DOCX。
- [ ] 用户能编辑并保存。
- [ ] callback 能写回文件。
- [ ] 再次进入仍显示用户手工修改内容。
- [ ] 用户看不到 TipTap 报告编辑器。
