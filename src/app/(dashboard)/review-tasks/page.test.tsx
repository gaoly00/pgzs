import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ReviewTasksPage from './page';
import { apiGet } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({
  apiGet: vi.fn(),
}));

describe('review task inbox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          data: {
            userId: 'reviewer-1',
            username: 'fushen',
            role: 'reviewer',
            tenantId: 'tenant-1',
          },
        } as never;
      }
      return {
        ok: true,
        data: {
          tasks: [{
            submissionPackageId: 'submission-1',
            projectId: 'project-1',
            projectName: '测试项目',
            projectNumber: 'JCJX-001',
            stage: 'review',
            submittedById: 'valuer-1',
            submittedByUsername: 'zuoyeren',
            submittedByDisplayName: '张作业',
            assigneeId: 'reviewer-1',
            assigneeUsername: 'fushen',
            assigneeDisplayName: '李复审',
            submittedAt: '2026-07-27T14:01:40.392Z',
          }],
          completedTasks: [{
            submissionPackageId: 'completed-1',
            projectId: 'project-completed-1',
            projectName: '已审核项目',
            projectNumber: 'JCJX-002',
            stage: 'final_review',
            status: 'approved',
            submittedById: 'valuer-2',
            submittedByUsername: 'wangzuoye',
            submittedByDisplayName: '王作业',
            assigneeId: 'reviewer-1',
            assigneeUsername: 'fushen',
            assigneeDisplayName: '李终审',
            submittedAt: '2026-07-27T14:01:40.392Z',
            completedAt: '2026-07-28T14:01:40.392Z',
          }],
        },
      } as never;
    });
  });

  it('shows the signed-in reviewer only their assigned project task', async () => {
    render(<ReviewTasksPage />);

    await waitFor(() => expect(screen.getByText('测试项目')).toBeInTheDocument());
    expect(screen.getByText('JCJX-001')).toBeInTheDocument();
    expect(screen.getByText('张作业（zuoyeren）')).toBeInTheDocument();
    expect(screen.getByText('李复审（fushen）')).toBeInTheDocument();
    expect(screen.getByText('审核完成')).toBeInTheDocument();
    expect(screen.getByText('已审核项目')).toBeInTheDocument();
    expect(screen.getByText('已通过')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看审核' })).toHaveAttribute(
      'href',
      '/projects/project-completed-1/review',
    );
    expect(screen.getByRole('link', { name: '进入审核' })).toHaveAttribute(
      'href',
      '/projects/project-1/review',
    );
    expect(apiGet).toHaveBeenCalledWith('/api/workflow/tasks');
  });

  it('falls back to the account without duplicating it for legacy users', async () => {
    vi.mocked(apiGet).mockImplementation(async (url) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          data: {
            userId: 'reviewer-1',
            username: 'fushen',
            role: 'reviewer',
            tenantId: 'tenant-1',
          },
        } as never;
      }
      return {
        ok: true,
        data: {
          tasks: [{
            submissionPackageId: 'submission-legacy',
            projectId: 'project-legacy',
            projectName: '旧项目',
            projectNumber: null,
            stage: 'review',
            submittedById: 'valuer-legacy',
            submittedByUsername: 'legacy-valuer',
            submittedByDisplayName: 'legacy-valuer',
            assigneeId: 'reviewer-legacy',
            assigneeUsername: 'legacy-reviewer',
            assigneeDisplayName: 'legacy-reviewer',
            submittedAt: '2026-07-27T14:01:40.392Z',
          }],
          completedTasks: [],
        },
      } as never;
    });

    render(<ReviewTasksPage />);

    await waitFor(() => expect(screen.getByText('旧项目')).toBeInTheDocument());
    expect(screen.getByText('legacy-valuer')).toBeInTheDocument();
    expect(screen.getByText('legacy-reviewer')).toBeInTheDocument();
    expect(screen.queryByText('legacy-valuer（legacy-valuer）')).not.toBeInTheDocument();
  });
});
