import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AdminUsersPage from './page';

const mockRedirect = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}));

describe('admin users redirect page', () => {
  it('redirects to the consolidated /admin/organization center', () => {
    render(<AdminUsersPage />);
    expect(mockRedirect).toHaveBeenCalledWith('/admin/organization');
  });
});
