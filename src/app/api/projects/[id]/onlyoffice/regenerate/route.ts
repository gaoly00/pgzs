import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject } from '@/lib/repositories/project-repo';
import {
  regenerateOnlyOfficeReport,
  WordTemplateRenderError,
} from '@/lib/onlyoffice-document-store';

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

  try {
    await regenerateOnlyOfficeReport(project);
  } catch (error) {
    if (error instanceof WordTemplateRenderError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    throw error;
  }

  return NextResponse.json({
    ok: true,
    message: '已按当前业务类型重新生成报告主稿，原报告已备份到 Versions。',
  });
});
