import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiPost, apiPostForm } from '@/lib/api-client';
import AdminContractsPage from './page';

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPostForm: vi.fn(),
}));

const template = {
  id: 'template-1',
  name: '标准合同模板',
  category: 'business',
  description: '模板说明',
  contentTemplate: '已有合同正文',
  filePath: undefined,
  fileName: undefined,
  fileSize: undefined,
  isDefault: true,
  numberPrefix: 'HT',
  dateFormat: 'YYYYMMDD',
  seqDigits: 4,
  resetCycle: 'month' as const,
};

describe('contract administration page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: {} });
    vi.mocked(apiPostForm).mockResolvedValue({ ok: true, data: {} });
  });

  it('maps contentTemplate into the existing template editor', async () => {
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: { templates: [template], canManage: true } });
    render(<AdminContractsPage />);

    fireEvent.click(await screen.findByRole('button', { name: '编辑' }));
    expect(screen.getByDisplayValue('已有合同正文')).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('YYYYMMDD');
  });

  it('does not expose management actions to a read-only user', async () => {
    vi.mocked(apiGet).mockResolvedValue({ ok: true, data: { templates: [template], canManage: false } });
    render(<AdminContractsPage />);

    await waitFor(() => expect(screen.getByText('标准合同模板')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '新建合同模板方案' })).not.toBeInTheDocument();
  });
});
