import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getMaterialById } from '@/lib/repositories/material-repo';
import { getMaterialFilePath, SAFE_PREVIEW_MIME_TYPES } from '@/lib/material-service';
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

    // 严格限制安全在线预览类型（仅允许 PDF、JPEG、PNG、WebP）
    const mime = (material.mimeType || '').toLowerCase().trim();
    if (!SAFE_PREVIEW_MIME_TYPES.has(mime)) {
      return NextResponse.json(
        { error: '该文件格式不支持在线预览，请直接下载查看' },
        { status: 403 }
      );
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
      action: AuditAction.MATERIAL_PREVIEW,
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

    // 针对预览，设置 inline Content-Disposition 以及严格的 CSP / nosniff
    // 彻底移除 allow-scripts，防止任何嵌入式脚本执行风险 (Stored XSS)
    return new NextResponse(webStream, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': material.sizeBytes.toString(),
        'Content-Disposition': `inline; filename="${encodedFilename}"; filename*=UTF-8''${encodedFilename}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
        'Content-Security-Policy': "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (error: any) {
    console.error('Failed to preview material:', error);
    return NextResponse.json({ error: '预览文件失败' }, { status: 500 });
  }
}
