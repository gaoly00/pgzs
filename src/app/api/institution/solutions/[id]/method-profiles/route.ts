import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { readStoredAsset } from '@/lib/solution-file-store';
import { inspectMethodTemplates, methodProfileLabel } from '@/lib/solution-method-preview';

export const GET = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id } = await params;
  const solution = getSolutionVersion(session.tenantId, id);
  if (!solution) return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });

  const excelBytes = solution.excel ? readStoredAsset(solution.excel) : undefined;
  const wordBytes = solution.word ? readStoredAsset(solution.word) : undefined;
  const inspection = inspectMethodTemplates({ excelBytes, wordBytes });

  return NextResponse.json({
    ...inspection,
    profiles: inspection.profiles.map((profile) => ({
      ...profile,
      label: methodProfileLabel(profile.selectedMethods),
    })),
  });
}, ['admin', 'manager', 'reviewer']);
