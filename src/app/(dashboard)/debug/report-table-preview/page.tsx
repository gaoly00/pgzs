"use client"

import { useMemo } from "react"
import { generateAllComparisonTables } from "@/lib/report-table-generator"

// 复刻计分引擎
function getFactorScore(factor: any, caseId: string): number {
    const cv = factor.cellValues[caseId]
    if (cv && cv.value != null) return cv.value
    const cr = factor.caseRatings[caseId]
    if (!cr) return 100
    const n = parseFloat(cr)
    if (isNaN(n) || n === 0) return 100
    return Math.round((100 / n) * 10000) / 100
}
function calcComprehensiveCoefficient(factors: any[], caseId: string): number {
    let p = 1
    for (const f of factors) { const s = getFactorScore(f, caseId); p *= s === 0 ? 1 : s / 100 }
    return Math.round(p * 10000) / 10000
}

const mockData = {
    cases: [
        { id: "A", name: "实例A", basePrice: 15000 },
        { id: "B", name: "实例B", basePrice: 14500 },
        { id: "C", name: "实例C", basePrice: 15200 },
    ],
    factors: [
        { name: "交易情况", subjectRating: "100", caseRatings: { A: "100", B: "100", C: "100" }, notes: { A: "正常交易", B: "正常交易", C: "正常交易" }, cellValues: {} },
        { name: "市场状况", subjectRating: "一般", caseRatings: { A: "100", B: "98", C: "102" }, notes: { A: "市场平稳", B: "近期略降", C: "近期略涨" }, cellValues: {} },
        { name: "位置", subjectRating: "一般", caseRatings: { A: "100", B: "100", C: "100" }, notes: { A: "同区域", B: "同区域", C: "同区域" }, cellValues: {} },
        { name: "交通条件", subjectRating: "一般", caseRatings: { A: "100", B: "100", C: "100" }, notes: { A: "便利", B: "便利", C: "便利" }, cellValues: {} },
        { name: "环境条件", subjectRating: "一般", caseRatings: { A: "100", B: "96", C: "100" }, notes: { A: "良好", B: "略差", C: "良好" }, cellValues: {} },
    ],
    getFactorScore,
    calcComprehensiveCoefficient,
}

export default function DebugPreviewPage() {
    const { table1, table2, table3 } = useMemo(
        () => generateAllComparisonTables(mockData as any),
        [],
    )

    return (
        <div className="p-8 space-y-8 bg-white">
            <h1 className="text-xl font-bold">📄 报告表格预览</h1>

            <section>
                <h2 className="text-lg font-semibold mb-3">表一：比较因素条件说明表</h2>
                <div className="overflow-x-auto rounded-lg border" dangerouslySetInnerHTML={{ __html: table1 }} />
            </section>

            <section>
                <h2 className="text-lg font-semibold mb-3">表二：比较因素条件指数表</h2>
                <div className="overflow-x-auto rounded-lg border" dangerouslySetInnerHTML={{ __html: table2 }} />
            </section>

            <section>
                <h2 className="text-lg font-semibold mb-3">表三：比较因素修正系数表</h2>
                <div className="overflow-x-auto rounded-lg border" dangerouslySetInnerHTML={{ __html: table3 }} />
            </section>

            {/* 基础表格样式 */}
            <style dangerouslySetInnerHTML={{ __html: `
                .report-table { width:100%; border-collapse:collapse; font-size:14px; }
                .report-table th { background:#f1f5f9; padding:10px 14px; text-align:center; font-weight:600; border:1px solid #cbd5e1; }
                .report-table td { padding:8px 14px; border:1px solid #e2e8f0; text-align:center; }
                .report-table .summary-row td { background:#fef3c7; font-weight:700; }
            `}} />
        </div>
    )
}
