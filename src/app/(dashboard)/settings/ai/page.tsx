'use client';

import { Bot } from 'lucide-react';

import { AiServiceForm } from '@/components/ai-review/ai-service-form';
import { PageShell } from '@/components/layout/page-shell';

export default function PersonalAiSettingsPage() {
  return <PageShell title="个人 AI 服务" subtitle="配置仅供你本人使用的报告审核服务" icon={Bot}><AiServiceForm scope="personal" /></PageShell>;
}
