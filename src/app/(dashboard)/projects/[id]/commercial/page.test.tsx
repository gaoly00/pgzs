import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ProjectCommercialPage from './page';
import { apiGet, apiPost } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  return { ...actual, use: () => ({ id: 'project-1' }) };
});

const summary = {
  card: {
    contractNumber: 'HT-001',
    pricingSource: '',
    expectedAmountCents: 100_000,
    dueDate: null,
  },
  payments: [],
  confirmedReceivedCents: 30_000,
  pendingReceivedCents: 0,
  outstandingCents: 70_000,
  paymentRatioBps: 3000,
  isSettled: false,
  issuanceReady: true,
  splits: [{
    id: 'split-1', userId: 'valuer-1', userDisplayName: '项目作业人', contributionRole: 'report_author',
    ratioBps: 3_000, fullAmountCents: 30_000, releasedAmountCents: 9_000,
  }],
  members: [{ id: 'valuer-1', displayName: '项目作业人' }],
  permissions: {
    canManageTerms: true,
    canClaimPayment: true,
    canManagePayments: true,
    canManageSplits: true,
    canExportMonthly: true,
  },
};

describe('project commercial card UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: summary } as never);
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: { summary } } as never);
  });

  it('shows the payment ratio and lets the operator claim a payment', async () => {
    render(<ProjectCommercialPage params={Promise.resolve({ id: 'project-1' })} />);

    await waitFor(() => expect(screen.getByRole('heading', { name: '商务收款' })).toBeInTheDocument());
    expect(screen.getByText('30.0%')).toBeInTheDocument();
    expect(screen.getByText('待回款 ￥700.00')).toBeInTheDocument();
    expect(screen.getByText('当前可结算: ￥90.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '导出月度明细' })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/finance/export-monthly?month='),
    );

    fireEvent.click(screen.getByRole('button', { name: '认领登记收款' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('认领金额（元）'), { target: { value: '700' } });
    fireEvent.change(within(dialog).getByLabelText('到账日期'), { target: { value: '2026-08-25' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '提交认领' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/projects/project-1/commercial', expect.objectContaining({
      amountCents: 70_000,
      receivedAt: '2026-08-25',
    })));
  });

  it('hides write actions when the user only has read-only access', async () => {
    const readOnlySummary = {
      ...summary,
      permissions: {
        canManageTerms: false,
        canClaimPayment: false,
        canManagePayments: false,
        canManageSplits: false,
        canExportMonthly: false,
      },
    };
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: readOnlySummary } as never);

    render(<ProjectCommercialPage params={Promise.resolve({ id: 'project-1' })} />);

    await waitFor(() => expect(screen.getByRole('heading', { name: '商务收款' })).toBeInTheDocument());

    // Should not show drafting contract button or claim button
    expect(screen.queryByRole('button', { name: '起草业务合同' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '认领登记收款' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存提成分配方案' })).not.toBeInTheDocument();
    expect(screen.getByText('项目作业人或财务人员可起草业务合同并设定应收金额基准。')).toBeInTheDocument();
  });
});
