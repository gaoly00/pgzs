'use client';

import { use } from 'react';

import { ProjectCalculationWorkspace } from '@/components/workspace/project-calculation-workspace';

export default function CalculationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProjectCalculationWorkspace projectId={id} active />;
}
