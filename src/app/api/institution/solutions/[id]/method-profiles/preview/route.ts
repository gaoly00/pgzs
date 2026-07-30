import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { isMethodKey, type MethodKey } from '@/lib/solution-contract';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { readStoredAsset } from '@/lib/solution-file-store';
import { compileMethodPreview, type MethodPreviewKind } from '@/lib/solution-method-preview';

function parseMethods(value: string | null): MethodKey[] {
  if (!value) return [];
  const methods = value.split(',').map((item) => item.trim()).filter(Boolean);
  if (!methods.every(isMethodKey)) return [];
  return methods as MethodKey[];
}

export const GET = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id } = await params;
  const kind = request.nextUrl.searchParams.get('kind');
  if (kind !== 'excel' && kind !== 'word') {
    return NextResponse.json({ error: '预览文件类型无效' }, { status: 400 });
  }
  const selectedMethods = parseMethods(request.nextUrl.searchParams.get('methods'));
  if (selectedMethods.length < 1 || selectedMethods.length > 2) {
    return NextResponse.json({ error: '请选择 1 种或 2 种估价方法' }, { status: 400 });
  }

  const solution = getSolutionVersion(session.tenantId, id);
  if (!solution) return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });
  if (!solution.excel || !solution.word) {
    return NextResponse.json({ error: '请先上传 Excel 和 Word 模板' }, { status: 422 });
  }

  try {
    const file = compileMethodPreview({
      kind: kind as MethodPreviewKind,
      selectedMethods,
      excelBytes: readStoredAsset(solution.excel),
      wordBytes: readStoredAsset(solution.word),
      excelFile: solution.excel,
      wordFile: solution.word,
    });
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        'Content-Type': file.contentType,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : '生成组合预览失败',
    }, { status: 422 });
  }
}, ['admin', 'manager', 'reviewer']);
