import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import OrganizationManagementPage from './page';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
}));

const units = [
  { id: 'default:tenant-acceptance', name: '未分配部门', parentId: null, managerUserId: null },
  { id: 'unit-project-team', name: '第一项目组', parentId: null, managerUserId: 'manager-1' },
];

const members = [
  { id: 'admin-1', username: 'admin001', displayName: '机构管理员', organizationUnitId: 'default:tenant-acceptance', businessRoles: ['valuer'] },
  { id: 'operator-1', username: 'operator001', displayName: '项目作业人', organizationUnitId: 'unit-project-team', businessRoles: ['valuer'] },
  { id: 'manager-1', username: 'manager001', displayName: '部门负责人', organizationUnitId: 'unit-project-team', businessRoles: ['reviewer'] },
];

describe('organization management acceptance UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          data: { userId: 'admin-1', username: 'admin001', role: 'admin', tenantId: 'tenant-acceptance' },
        } as never;
      }
      return { ok: true, data: { units, members } } as never;
    });
    vi.mocked(apiPost).mockResolvedValue({ ok: true, data: {} } as never);
    vi.mocked(apiPatch).mockResolvedValue({ ok: true, data: {} } as never);
  });

  it('shows the institution organization and lets the administrator create a department', async () => {
    render(<OrganizationManagementPage />);

    await waitFor(() => expect(screen.getByRole('heading', { name: '组织与人员' })).toBeInTheDocument());
    expect(screen.getAllByText('第一项目组').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('项目作业人')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建部门' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建成员' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '新建部门' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('部门名称'), { target: { value: '第二项目组' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/admin/organization', {
      action: 'create_unit',
      name: '第二项目组',
      parentId: null,
      managerUserId: null,
    }));
  });

  it('lets the administrator add a review identity to a member and save it', async () => {
    render(<OrganizationManagementPage />);

    await waitFor(() => expect(screen.getByText('项目作业人')).toBeInTheDocument());
    const row = screen.getByText('项目作业人').closest('tr');
    expect(row).not.toBeNull();
    const memberRow = within(row!);
    fireEvent.click(memberRow.getByRole('button', { name: '复审人员' }));
    fireEvent.click(memberRow.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/admin/organization', {
      action: 'update_member',
      userId: 'operator-1',
      organizationUnitId: 'unit-project-team',
      businessRoles: ['valuer', 'reviewer'],
    }));
  });

  it('lets the administrator create a new member directly from the organization center', async () => {
    render(<OrganizationManagementPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: '新建成员' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '新建成员' }));

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('真实姓名'), { target: { value: '李四' } });
    fireEvent.change(within(dialog).getByLabelText('登录用户名'), { target: { value: 'lisi01' } });
    fireEvent.change(within(dialog).getByLabelText('初始密码'), { target: { value: 'password123' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建成员' }));

    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/admin/organization', {
      action: 'create_member',
      username: 'lisi01',
      displayName: '李四',
      password: 'password123',
      organizationUnitId: 'default:tenant-acceptance',
      businessRoles: ['valuer'],
    }));
  });
});
