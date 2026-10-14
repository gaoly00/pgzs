'use client';

import { Bot } from 'lucide-react';

import { RequireRole } from '@/components/auth/require-role';
import { AiServiceForm } from '@/components/ai-review/ai-service-form';
import { PageShell } from '@/components/layout/page-shell';

export default function InstitutionAiSettingsPage() {
  return <RequireRole allowedRoles={['admin']}><PageShell title="机构 AI 服务" subtitle="管理全机构的审核服务与提交要求" icon={Bot}><AiServiceForm scope="institution" /></PageShell></RequireRole>;
}
