import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getMaterialById } from '@/lib/repositories/material-repo';
import { getMaterialFilePath } from '@/lib/material-service';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import fs from 'fs/promises';
import { createReadStream } from 'fs';
import { Readable } from 'stream';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; materialId: string }> }
) {
  try {
    const session = await verifySession();
    if (!session) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }

    const { id: projectId, materialId } = await context.params;
    const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
    if (!project) {
      return NextResponse.json({ error: '项目不存在或无权访问' }, { status: 404 });
    }

    const material = getMaterialById(session.tenantId, projectId, materialId);
    if (!material) {
      return NextResponse.json({ error: '资料不存在' }, { status: 404 });
    }

    const filePath = getMaterialFilePath(session.tenantId, projectId, material.id);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) {
        return NextResponse.json({ error: '物理文件不存在' }, { status: 404 });
      }
    } catch {
      return NextResponse.json({ error: '物理文件不存在' }, { status: 404 });
    }

    // 审计日志
    writeAuditLog({
      action: AuditAction.MATERIAL_DOWNLOAD,
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: material.id,
      targetType: 'project_material',
      details: JSON.stringify({
        projectId,
        fileName: material.fileName,
        sizeBytes: material.sizeBytes,
      }),
    });

    const nodeStream = createReadStream(filePath);
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
    const encodedFilename = encodeURIComponent(material.fileName);

    return new NextResponse(webStream, {
      status: 200,
      headers: {
        'Content-Type': material.mimeType || 'application/octet-stream',
        'Content-Length': material.sizeBytes.toString(),
        'Content-Disposition': `attachment; filename="${encodedFilename}"; filename*=UTF-8''${encodedFilename}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
      },
    });
  } catch (error: any) {
    console.error('Failed to download material:', error);
    return NextResponse.json({ error: '下载文件失败' }, { status: 500 });
  }
}
