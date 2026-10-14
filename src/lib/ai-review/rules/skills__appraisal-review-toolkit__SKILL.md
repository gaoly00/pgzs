---
name: appraisal-review-toolkit
description: 房地产估价报告审核效率工具包。提供可执行的自动化脚本，大幅提升三级审核效率：一键提取报告全文（docx/pdf/txt/md）、测算表Excel自动化审计（5类错误扫描+公式重算）、报告文本与测算表17项交叉核对、按估价目的自动生成评审打分表骨架与审核问题明细表模板。配合 scripts/ 目录下的 Python 脚本使用。触发关键词：自动化审核、批量审核、提取报告、测算表审计、交叉核对、打分表、审核模板、提高效率、加速审核。
agent_created: true
---

# 房地产估价审核效率工具包

## Overview

本工具包提供**可执行的 Python 脚本**，把审核流程中重复性、机械性的工作自动化，让审核师把精力集中在专业判断上。脚本位于 `scripts/` 目录，模板位于 `templates/` 目录。

**核心价值：** 一份 50 页的估价报告，人工通读约需 40-60 分钟；使用本工具包可将机械环节压缩到 5-10 分钟，专业判断环节保持人工。

**触发关键词：** 自动化审核、批量审核、提取报告、测算表审计、交叉核对、打分表、审核模板、提高效率、加速审核

---

## 脚本清单

| 脚本 | 功能 | 输入 | 输出 |
|------|------|------|------|
| `extract_report.py` | 一键提取报告全文 | .docx/.pdf/.txt/.md 文件路径 | 纯文本（stdout 或文件） |
| `audit_spreadsheet.py` | 测算表自动化审计 | .xlsx 文件路径 | 5类错误清单 + 关键公式重算结果 |
| `cross_check.py` | 报告×测算表交叉核对 | 报告文本 + 测算表 | 17项核对结果清单 |
| `gen_review_sheet.py` | 评审打分表骨架生成 | 估价目的（抵押/征收/转让等） | 评审打分表 Markdown 模板 |

---

## 快速使用流程（三审制提效）

### 场景一：单份报告快速初审（5-10 分钟）

```
Step 1: python scripts/extract_report.py report.docx > report.txt
        （提取全文，若为扫描件需先 OCR 或标注清晰度限制）
Step 2: python scripts/gen_review_sheet.py 抵押 > review_sheet.md
        （按估价目的生成打分表骨架）
Step 3: 人工通读 report.txt，对照 review_sheet.md 逐项标注问题
Step 4: python scripts/audit_spreadsheet.py 测算表.xlsx > audit.txt
        （测算表机械性错误自动扫描）
Step 5: python scripts/cross_check.py report.txt 测算表.xlsx > cross.txt
        （报告与测算表数据一致性自动核对）
Step 6: 汇总 audit.txt + cross.txt 结果到问题清单，人工复核后定级
```

### 场景二：批量审核多份报告（同委托人/同项目）

```
for f in 报告1.docx 报告2.docx 报告3.docx; do
  python scripts/extract_report.py "$f" > "${f%.docx}.txt"
done
# 生成统一打分表骨架，批量通读，统一汇总问题清单
python scripts/gen_review_sheet.py 抵押 > review_sheet.md
```

### 场景三：测算表专项核查（银行/机构质控）

```
python scripts/audit_spreadsheet.py 测算表.xlsx --deep
# --deep 模式：对每个含公式单元格用 Python 独立重算并对比缓存值
```

---

## 脚本详细说明

### 1. extract_report.py — 报告全文提取

```bash
python scripts/extract_report.py <file> [--output <out.txt>]
```

**支持格式：**
- `.docx`：zipfile + XML 解析（无需第三方库）
- `.pdf`：尝试 pdfplumber/PyPDF2，均不可用时提示"请先转换文本或提供扫描件 OCR"
- `.txt/.md`：直接读取

**注意事项：**
- 扫描件 PDF（纯图片）无法直接提取文本，须标注"因文件清晰度限制，部分数值未能复核"
- 提取结果保留段落结构，便于定位问题所在章节

### 2. audit_spreadsheet.py — 测算表自动化审计

```bash
python scripts/audit_spreadsheet.py <file.xlsx> [--deep]
```

**自动检查 5 类错误：**

| 错误类型 | 检测方法 |
|---------|---------|
| 公式错误值 | 扫描单元格值含 #REF!/#DIV/0!/#VALUE!/#N/A/#NAME? |
| 外部链接断裂 | 扫描公式含 `[文件名]` 外部引用，检查文件是否存在 |
| 跨表引用错误 | 扫描公式引用的 Sheet 名是否存在 |
| 参数一致性 | 提取关键参数（面积/年限/利率/费率）出现位置，供人工比对 |
| 加权汇总 | 检查权重列合计是否为 100% |

`--deep` 模式：对含公式单元格，用 Python 重算基础运算并对比缓存值（注意 openpyxl 不计算公式，仅对简单四则/求和做重算）。

### 3. cross_check.py — 报告×测算表交叉核对

```bash
python scripts/cross_check.py <report.txt> <sheet.xlsx> [--output <cross.txt>]
```

**自动提取并比对的 17 项：**
1. 建筑面积 2. 土地面积 3. 价值时点 4. 剩余使用年限 5. 还原利率/资本化率 6. 建安工程费单价 7. 各项费率 8. 综合成新率 9. 可比实例价格 10. 比准价格 11. 估价对象单价 12. 估价对象总价 13. 土地总价 14. 建筑物总价 15. 房地产总价值 16. 法定优先受偿款 17. 抵押价值

**方法：** 从报告文本中用正则抽取数字+单位模式，从测算表中提取对应单元格值，输出差异清单。自动提取有局限，差异项须人工确认后定级。

### 4. gen_review_sheet.py — 评审打分表骨架生成

```bash
python scripts/gen_review_sheet.py <估价目的> [--output <review_sheet.md>]
```

**支持估价目的：** 抵押（100+20+30）、征收（100+30）、转让（100+30）、作价入股（100+30）、课税（100+30）、清算（100+30）、司法（100+30+司法专项）

**输出：** 标准评审打分表 Markdown（含全部子项、标准分、得分空位、扣分说明空位），审核师只需逐项填写，无需每次手工重建表格。

---

## 模板清单

| 模板 | 用途 |
|------|------|
| `templates/review-sheet.md` | 评审打分表模板（通用 + 抵押特殊项） |
| `templates/review-report.md` | 审核意见书模板（基本信息/问题明细/打分表/修改意见/总体评价） |

**使用方式：** 作为审核输出骨架，逐项填充。

---

## Key Principles

1. **脚本辅助、人工决策**：脚本只做机械提取与扫描，所有问题定级与判断由审核师完成
2. **先跑脚本再通读**：先自动扫描发现疑点，再带着疑点通读全文，效率最高
3. **输出可追溯**：所有自动提取结果标注来源（文件/单元格/行号），便于复核
4. **局限透明**：正则提取与公式重算有局限，差异项须人工确认，不得直接定级
5. **扫描件标注**：无法提取文本的扫描件，标注"因文件清晰度限制，部分数值未能复核"

## 注意事项

- 脚本依赖：`audit_spreadsheet.py` 和 `cross_check.py` 需要 `openpyxl`；`extract_report.py` 的 PDF 支持需要 `pdfplumber` 或 `PyPDF2`。缺失时脚本会提示安装命令，或退化为提示信息
- Python 环境：使用系统 Python 3（建议 3.8+），Windows 下用 `python` 命令
- 脚本不修改源文件，只读取分析
- 批量审核时，先统一提取文本再逐个核对，避免重复解包
