import { redirect } from 'next/navigation';

export default function AdminUsersRedirectPage(): null {
  redirect('/admin/organization');
  return null;
}
