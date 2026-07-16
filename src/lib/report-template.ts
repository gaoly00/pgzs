/**
 * 估价报告默认模板
 *
 * 当前阶段只负责生成「在线报告草稿」：
 * 基础信息 + 比较法结果 + 估价结论。
 * 导出 Word / PDF 不在这里处理。
 */

type TemplateValue = string | number | null | undefined;

type TemplateProject = {
    name: string;
    projectNumber?: string;
    address?: string;
    valuationDate?: string;
    propertyType?: string;
    gfa?: number | null;
    extractedMetrics?: Record<string, string | number | null>;
};

function escapeHtml(value: TemplateValue): string {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function missing(label = '待填写'): string {
    return `<span style="color:#ef4444;background:#fef2f2;padding:0 4px;border-radius:2px;">【${label}】</span>`;
}

function isPresent(value: TemplateValue): boolean {
    return value !== null && value !== undefined && String(value).trim() !== '';
}

function toNumber(value: TemplateValue): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
        const normalized = value.replace(/,/g, '').trim();
        if (!normalized) return null;
        const n = Number(normalized);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function formatNumber(value: TemplateValue, fractionDigits = 2): string {
    const n = toNumber(value);
    if (n === null) return escapeHtml(value);
    return n.toLocaleString('zh-CN', {
        minimumFractionDigits: Number.isInteger(n) ? 0 : fractionDigits,
        maximumFractionDigits: fractionDigits,
    });
}

function formatPrice(value: TemplateValue, suffix: string): string {
    if (!isPresent(value)) return missing();
    return `<span style="font-weight:700;font-family:monospace;">${formatNumber(value)}</span>${suffix}`;
}

function formatPlain(value: TemplateValue, fallback = '待填写'): string {
    return isPresent(value) ? escapeHtml(value) : missing(fallback);
}

export function generateDefaultReportTemplate(
    project: TemplateProject,
    extra?: Record<string, string | number | null>,
): string {
    const metrics = project.extractedMetrics ?? {};
    const e = extra ?? {};

    const pick = (...keys: string[]): TemplateValue => {
        for (const key of keys) {
            if (isPresent(e[key])) return e[key];
            if (isPresent(metrics[key])) return metrics[key];
        }
        return undefined;
    };

    const projectName = pick('项目名称', 'project_name') ?? project.name;
    const projectNumber = pick('项目编号', 'project_number') ?? project.projectNumber;
    const propertyAddress = pick('估价对象坐落', 'property_address') ?? project.address;
    const valuationDate = pick('价值时点', 'valuation_date') ?? project.valuationDate;
    const propertyType = pick('物业类型', 'property_type') ?? project.propertyType;
    const buildingArea = pick('建筑面积', 'building_area', '比较法_建筑面积', 'salesComparison_buildingArea') ?? project.gfa;
    const reportDate = pick('报告日期', 'report_date') ?? new Date().toLocaleDateString('zh-CN');

    const comparisonUnitPrice = pick('比较法_最终单价', 'salesComparison_finalUnitPrice');
    const comparisonTotalPrice = pick('比较法_最终总价', 'salesComparison_finalTotalPrice');
    const comparisonWeightingMethod = pick('比较法_权重方式', 'salesComparison_weightingMethod');
    const comparisonUpdatedAt = pick('比较法_更新时间', 'salesComparison_updatedAt');

    const finalUnitPrice = pick(
        '最终评估单价',
        '最终估价单价',
        'finalConclusion_unitPrice',
        'subject_value_unit',
        '比较法_最终单价',
        'salesComparison_finalUnitPrice',
    );
    const finalTotalPrice = pick(
        '最终评估总价',
        '最终估价总价',
        'finalConclusion_totalPrice',
        'subject_value_total',
        '比较法_最终总价',
        'salesComparison_finalTotalPrice',
    );
    const finalTotalPriceWan = pick('最终评估总价_万元', 'finalConclusion_totalPriceWan');
    const finalTotalPriceChinese = pick('最终评估总价_大写');
    const weightDescription = pick('最终估价方法权重说明', '方法权重汇总');

    const caseCount = Math.max(0, Math.min(10, toNumber(pick('比较法_案例数量', 'salesComparison_caseCount')) ?? 0));
    const caseRows: string[] = [];
    for (let i = 1; i <= caseCount; i += 1) {
        const caseName = pick(`比较法_案例${i}_名称`, `salesComparison_case${i}_name`);
        const caseDate = pick(`比较法_案例${i}_成交日期`, `salesComparison_case${i}_transactionDate`);
        const adjustedUnitPrice = pick(`比较法_案例${i}_修正后单价`, `salesComparison_case${i}_adjustedUnitPrice`);
        const weight = pick(`比较法_案例${i}_权重`, `salesComparison_case${i}_weight`);
        const coefficient = pick(`比较法_案例${i}_综合修正系数`, `salesComparison_case${i}_coefficient`);

        caseRows.push(`<tr>
            <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(caseName, `案例${i}`)}</td>
            <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(caseDate, '未填写')}</td>
            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${isPresent(adjustedUnitPrice) ? formatNumber(adjustedUnitPrice) : '—'}</td>
            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${isPresent(weight) ? formatNumber(weight, 4) : '—'}</td>
            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${isPresent(coefficient) ? formatNumber(coefficient, 4) : '—'}</td>
        </tr>`);
    }

    const comparisonCaseTable = caseRows.length > 0
        ? `<table style="width:100%;border-collapse:collapse;margin:12px 0;">
            <thead>
                <tr>
                    <th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:left;">可比实例</th>
                    <th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:left;">成交日期</th>
                    <th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">修正后单价</th>
                    <th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">权重</th>
                    <th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">综合修正系数</th>
                </tr>
            </thead>
            <tbody>${caseRows.join('')}</tbody>
        </table>`
        : `<p>${missing('暂无比较法案例数据')}</p>`;

    return `
<h1 style="text-align:center;margin-bottom:0;">房地产估价报告</h1>
<p style="text-align:center;color:#6b7280;font-size:14px;">Real Estate Valuation Report</p>

<hr />

<h2>一、估价对象基本情况</h2>
<table style="width:100%;border-collapse:collapse;">
  <tbody>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;width:30%;">项目名称</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(projectName)}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">项目编号</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(projectNumber)}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">坐落</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(propertyAddress)}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">物业类型</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(propertyType)}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">建筑面积</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${isPresent(buildingArea) ? `${formatNumber(buildingArea)} ㎡` : missing()}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">价值时点</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPlain(valuationDate)}</td>
    </tr>
  </tbody>
</table>

<h2>二、估价方法</h2>
<p>本次估价采用比较法进行测算。比较法是将估价对象与价值时点近期发生交易的类似房地产进行比较，对交易情况、市场状况、区位状况、实物状况、权益状况等因素进行修正后，求取估价对象价值的方法。</p>

<h2>三、比较法测算过程</h2>
<p>本次比较法测算选取可比实例，并根据各实例与估价对象之间的差异进行修正。可比实例测算结果如下：</p>
${comparisonCaseTable}

<table style="width:100%;border-collapse:collapse;margin:12px 0;">
  <tbody>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;width:30%;">比较法最终单价</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPrice(comparisonUnitPrice, ' 元/㎡')}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">比较法最终总价</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${formatPrice(comparisonTotalPrice, ' 元')}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">权重方式</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${isPresent(comparisonWeightingMethod) ? formatPlain(comparisonWeightingMethod) : '—'}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f9fafb;font-weight:600;">测算更新时间</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${isPresent(comparisonUpdatedAt) ? formatPlain(comparisonUpdatedAt) : '—'}</td>
    </tr>
  </tbody>
</table>

<h2>四、估价结论</h2>
<p>经综合分析，本次估价结果如下：</p>
<table style="width:100%;border-collapse:collapse;">
  <tbody>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f0f9ff;font-weight:600;width:30%;">评估单价</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;font-size:18px;font-weight:700;color:#1d4ed8;">${formatPrice(finalUnitPrice, ' 元/㎡')}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f0f9ff;font-weight:600;">评估总价</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;font-size:18px;font-weight:700;color:#1d4ed8;">${formatPrice(finalTotalPrice, ' 元')}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f0f9ff;font-weight:600;">评估总价（万元）</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${isPresent(finalTotalPriceWan) ? `${formatNumber(finalTotalPriceWan)} 万元` : '—'}</td>
    </tr>
    <tr>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;background:#f0f9ff;font-weight:600;">大写金额</td>
      <td style="border:1px solid #e5e7eb;padding:8px 12px;">${isPresent(finalTotalPriceChinese) ? formatPlain(finalTotalPriceChinese) : '—'}</td>
    </tr>
  </tbody>
</table>
${isPresent(weightDescription) ? `<p style="margin-top:8px;"><strong>方法权重说明：</strong>${formatPlain(weightDescription)}</p>` : ''}

<h2>五、估价假设和限制条件</h2>
<ol>
  <li>本报告估价结果基于价值时点的市场状况。</li>
  <li>本报告测算结果依赖于已录入的基础信息和比较法测算数据。</li>
  <li>其他假设和限制条件由估价师根据项目实际情况补充。</li>
</ol>

<hr />

<p style="text-align:right;color:#6b7280;font-size:13px;">
  估价机构：【机构名称】<br />
  估价师：【估价师姓名】<br />
  报告日期：${formatPlain(reportDate)}
</p>
`.trim();
}
