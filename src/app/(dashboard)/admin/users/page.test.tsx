import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AdminUsersPage from './page';
import { apiGet, apiPost } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
}));

const users = [
  { id: 'admin-1', username: 'gaoly00', displayName: '高丽', role: 'admin', createdAt: '2026-02-20T00:00:00.000Z' },
  { id: 'reviewer-1', username: 'fushen', displayName: '复审人员', role: 'reviewer', createdAt: '2026-07-23T00:00:00.000Z' },
  { id: 'manager-1', username: 'zhongshen', displayName: '终审负责人', role: 'manager', createdAt: '2026-07-23T00:00:00.000Z' },
  { id: 'valuer-1', username: 'zuoyeren', displayName: '张三', role: 'valuer', createdAt: '2026-07-23T00:00:00.000Z' },
];

describe('admin user management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          data: { userId: 'admin-1', username: 'gaoly00', role: 'admin', tenantId: 'tenant-1' },
        } as never;
      }
      return {
        ok: true,
        data: {
          users,
          institution: { id: 'tenant-1', name: '北京京城捷信房地产评估有限公司' },
        },
      } as never;
    });
    vi.mocked(apiPost).mockResolvedValue({
      ok: true,
      data: { message: '密码已重置' },
    } as never);
  });

  it('shows institution members and the controlled employee/admin actions', async () => {
    render(<AdminUsersPage />);

    await waitFor(() => expect(screen.getByText('账号: zuoyeren')).toBeInTheDocument());
    expect(screen.getByText('张三')).toBeInTheDocument();
    expect(screen.getByText('账号: fushen')).toBeInTheDocument();
    expect(screen.getByText('账号: zhongshen')).toBeInTheDocument();
    expect(screen.getByText(/北京京城捷信房地产评估有限公司/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建员工' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '转让管理员' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: '重置密码' })).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: '新建员工' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('姓名')).toBeInTheDocument();
    expect(screen.getByLabelText('用户名')).toBeInTheDocument();
    expect(screen.getByLabelText('初始密码')).toBeInTheDocument();
    expect(screen.getByLabelText('角色')).toBeInTheDocument();
  });

  it('creates an employee with a separate display name and login account', async () => {
    vi.mocked(apiPost).mockResolvedValue({
      ok: true,
      data: { message: '员工已创建' },
    } as never);
    render(<AdminUsersPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: '新建员工' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '新建员工' }));
    fireEvent.change(screen.getByLabelText('姓名'), { target: { value: ' 李 四 ' } });
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'lisi001' } });
    fireEvent.change(screen.getByLabelText('初始密码'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/admin/users', {
      action: 'create_employee',
      displayName: '李 四',
      username: 'lisi001',
      password: 'secret123',
      role: 'valuer',
    }));
  });

  it('rejects an invalid employee display name before creating the account', async () => {
    render(<AdminUsersPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: '新建员工' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '新建员工' }));
    fireEvent.change(screen.getByLabelText('姓名'), { target: { value: '李@' } });
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'lisi001' } });
    fireEvent.change(screen.getByLabelText('初始密码'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: '创建' }));

    expect(screen.getByText('姓名仅允许中文、英文字母、数字、空格、间隔点和连字符')).toBeInTheDocument();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('lets the institution administrator set a new password for an employee', async () => {
    render(<AdminUsersPage />);

    await waitFor(() => expect(screen.getByText('账号: zuoyeren')).toBeInTheDocument());
    fireEvent.click(screen.getByTitle('重置 zuoyeren 的密码'));

    expect(screen.getByRole('dialog', { name: '重置 zuoyeren 的密码' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'newpass123' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'newpass123' } });
    fireEvent.click(screen.getByRole('button', { name: '确认重置' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/admin/users', {
      action: 'reset_password',
      targetUserId: 'valuer-1',
      newPassword: 'newpass123',
    }));
  });
});
