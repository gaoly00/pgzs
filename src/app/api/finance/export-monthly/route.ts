import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';

import { withAuth } from '@/lib/auth/with-auth';
import { hasBusinessRole } from '@/lib/organization-store';
import { listMonthlyCommercialExportRows } from '@/lib/repositories/commercial-repo';
import { workflowApiError } from '@/lib/api/workflow-api-errors';

const ROLE_LABELS = {
  business_development: '业务拓展',
  site_inspection: '现场查勘',
  report_author: '报告撰写',
  report_reviewer: '报告审核',
  other: '其他',
} as const;

export const GET = withAuth(async (request: NextRequest, session) => {
  if (!hasBusinessRole(session.tenantId, session.userId, 'finance')) {
    return NextResponse.json({ error: '需要财务身份才能导出月度明细' }, { status: 403 });
  }
  const month = new URL(request.url).searchParams.get('month') ?? '';
  try {
    const rows = listMonthlyCommercialExportRows(session.tenantId, month);
    const sheet = XLSX.utils.json_to_sheet(rows.map((row) => ({
      项目名称: row.projectName,
      项目编号: row.projectNumber ?? '',
      合同编号: row.contractNumber,
      应收金额: row.expectedAmountCents / 100,
      本月确认回款: row.receivedThisMonthCents / 100,
      累计确认回款: row.cumulativeReceivedCents / 100,
      收益人: row.userDisplayName,
      贡献岗位: ROLE_LABELS[row.contributionRole],
      分配比例: `${(row.ratioBps / 100).toFixed(2)}%`,
      本月可结算提成: row.commissionReleasedThisMonthCents / 100,
    })));
    sheet['!cols'] = [
      { wch: 28 }, { wch: 18 }, { wch: 18 }, { wch: 14 }, { wch: 16 },
      { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 18 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, '月度回款与提成');
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${month}-回款与提成明细.xlsx`)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return workflowApiError(error);
  }
});
