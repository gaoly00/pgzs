import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import SettingsPage from './page';
import { apiGet, apiPatch } from '@/lib/api-client';

const router = { push: vi.fn(), refresh: vi.fn() };

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
}));

describe('settings role visibility', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not show administrator tools to a valuer', async () => {
    vi.mocked(apiGet).mockResolvedValue({
      ok: true,
      data: { username: 'zuoyeren', displayName: '张三', role: 'valuer' },
    } as never);

    render(<SettingsPage />);

    await waitFor(() => expect(screen.getByText('张三')).toBeInTheDocument());
    expect(screen.getByText('zuoyeren')).toBeInTheDocument();
    expect(screen.queryByText('管理员工具')).not.toBeInTheDocument();
  });

  it('shows institution AI service to an institution administrator and does not show duplicate admin tools', async () => {
    vi.mocked(apiGet).mockResolvedValue({
      ok: true,
      data: { username: 'gaoly00', displayName: '高丽', role: 'admin' },
    } as never);

    render(<SettingsPage />);

    await waitFor(() => expect(screen.getByText('机构 AI 服务')).toBeInTheDocument());
    expect(screen.queryByText('管理员工具')).not.toBeInTheDocument();
    expect(screen.queryByText('组织与人员')).not.toBeInTheDocument();
  });

  it('lets the current user update their display name without changing the login account', async () => {
    vi.mocked(apiGet).mockResolvedValue({
      ok: true,
      data: { username: 'zuoyeren', displayName: '张三', role: 'valuer' },
    } as never);
    vi.mocked(apiPatch).mockResolvedValue({
      ok: true,
      data: { ok: true, displayName: '李 四' },
    } as never);

    render(<SettingsPage />);
    const displayNameInput = await screen.findByLabelText('姓名');
    await waitFor(() => expect(displayNameInput).toHaveValue('张三'));
    fireEvent.change(displayNameInput, { target: { value: ' 李 四 ' } });
    fireEvent.click(screen.getByRole('button', { name: '保存姓名' }));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/auth/me', {
      displayName: '李 四',
    }));
    expect(screen.getByText('zuoyeren')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('李 四')).toBeInTheDocument());
  });

  it('rejects an invalid display name before saving', async () => {
    vi.mocked(apiGet).mockResolvedValue({
      ok: true,
      data: { username: 'zuoyeren', displayName: '张三', role: 'valuer' },
    } as never);

    render(<SettingsPage />);
    const displayNameInput = await screen.findByLabelText('姓名');
    await waitFor(() => expect(displayNameInput).toHaveValue('张三'));
    fireEvent.change(displayNameInput, { target: { value: '张@' } });
    fireEvent.click(screen.getByRole('button', { name: '保存姓名' }));

    expect(screen.getByText('姓名仅允许中文、英文字母、数字、空格、间隔点和连字符')).toBeInTheDocument();
    expect(apiPatch).not.toHaveBeenCalled();
  });
});
