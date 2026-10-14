import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { logger } from '@/lib/logger';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { replaceDraftSolutionAssets, type ReplaceDraftSolutionAssetsInput } from '@/lib/solution-asset-service';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';
import {
  MAX_SOLUTION_ASSET_BYTES,
  MAX_SOLUTION_ASSET_REQUEST_BYTES,
} from '@/lib/solution-file-store';
import { fileExceedsLimit, validateUploadContentLength } from '@/lib/upload-request-limits';

function isUpload(value: FormDataEntryValue | null): value is File {
  return value instanceof File && value.size > 0;
}

export const POST = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id } = await params;
  const solution = getSolutionVersion(session.tenantId, id);
  if (!solution) return NextResponse.json({ error: '方案版本不存在' }, { status: 404 });
  if (solution.status !== 'draft') return NextResponse.json({ error: '已发布或停用的方案版本不能覆盖文件' }, { status: 409 });

  const requestLength = validateUploadContentLength(
    request.headers,
    MAX_SOLUTION_ASSET_REQUEST_BYTES,
    '母版上传请求',
  );
  if (!requestLength.ok) {
    return NextResponse.json({ error: requestLength.error }, { status: requestLength.status });
  }

  const form = await request.formData();
  const excel = form.get('excel');
  const word = form.get('word');
  if (!isUpload(excel) && !isUpload(word)) {
    return NextResponse.json({ error: '请上传 excel 或 word 文件' }, { status: 400 });
  }
  if ((isUpload(excel) && fileExceedsLimit(excel, MAX_SOLUTION_ASSET_BYTES))
    || (isUpload(word) && fileExceedsLimit(word, MAX_SOLUTION_ASSET_BYTES))) {
    return NextResponse.json({ error: '母版单个文件大小不能超过 25MB' }, { status: 413 });
  }
  if (isUpload(excel) && !excel.name.toLowerCase().endsWith('.xlsx')) {
    return NextResponse.json({ error: 'Excel 母版必须是 .xlsx 文件' }, { status: 422 });
  }
  if (isUpload(word) && !word.name.toLowerCase().endsWith('.docx')) {
    return NextResponse.json({ error: 'Word 母版必须是 .docx 文件' }, { status: 422 });
  }

  try {
    const replacements: ReplaceDraftSolutionAssetsInput = {};
    if (isUpload(excel)) {
      const excelBytes = Buffer.from(await excel.arrayBuffer());
      const result = preflightWorkbook(excelBytes);
      replacements.excel = {
        fileName: excel.name,
        bytes: excelBytes,
        contract: {
          scalarKeys: Object.keys(result.extraction.scalars),
          blockKeys: Object.keys(result.extraction.blocks),
        },
        preflightRules: result.preflight,
      };
    }
    if (isUpload(word)) {
      replacements.word = {
        fileName: word.name,
        bytes: Buffer.from(await word.arrayBuffer()),
      };
    }
    const result = replaceDraftSolutionAssets(session.tenantId, id, replacements);
    if (result.cleanupPending) {
      logger.warn('Solution asset metadata updated but replaced draft cleanup is pending', {
        tenantId: session.tenantId,
        solutionVersionId: id,
      });
    }
    return NextResponse.json({
      solution: result.solution,
      cleanupPending: result.cleanupPending || undefined,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : '母版文件保存失败' }, { status: 422 });
  }
}, ['admin', 'manager']);
