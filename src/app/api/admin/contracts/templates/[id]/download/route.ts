import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getContractTemplateById } from '@/lib/repositories/contract-repo';
import {
  ContractTemplateFileError,
  readContractTemplateFile,
} from '@/lib/contract-template-files';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: '未登录' }, { status: 401 });

  const { id } = await context.params;
  const template = getContractTemplateById(session.tenantId, id);
  if (!template?.filePath) return NextResponse.json({ error: '模板文件不存在' }, { status: 404 });

  try {
    const fileBuffer = await readContractTemplateFile(session.tenantId, template.filePath);
    const fileName = (template.fileName || `${template.name}.docx`).replace(/[\r\n"]/g, '_');
    return new NextResponse(new Uint8Array(fileBuffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Length': String(fileBuffer.length),
        'Content-Disposition': `attachment; filename="contract-template.docx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof ContractTemplateFileError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return NextResponse.json({ error: '物理文件丢失' }, { status: 404 });
    }
    console.error('Failed to read contract template file', error);
    return NextResponse.json({ error: '模板文件读取失败' }, { status: 500 });
  }
}
