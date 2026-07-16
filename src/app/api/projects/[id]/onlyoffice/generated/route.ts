import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject } from '@/lib/repositories/project-repo';
import { generateOnlyOfficeDraft } from '@/lib/onlyoffice-document-store';

export const POST = withAuth(async (
  _request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const project = getProject(session.tenantId, projectId, session.userId);

  if (!project) {
    return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  }

  const draftPath = await generateOnlyOfficeDraft(project);

  return NextResponse.json({
    ok: true,
    fileName: path.basename(draftPath),
    message: '已生成最新数据草稿副本，未覆盖人工主稿。',
  });
});
