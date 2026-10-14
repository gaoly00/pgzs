import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';
import { hasBusinessRole } from '@/lib/organization-store';
import {
  type ContractDateFormat,
  getContractTemplateById,
  saveContractTemplate,
} from '@/lib/repositories/contract-repo';
import {
  ContractTemplateFileError,
  MAX_CONTRACT_TEMPLATE_BYTES,
  MAX_CONTRACT_TEMPLATE_REQUEST_BYTES,
  removeContractTemplateFile,
  validateContractTemplateUpload,
  writeContractTemplateFile,
} from '@/lib/contract-template-files';
import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';
import { fileExceedsLimit, validateUploadContentLength } from '@/lib/upload-request-limits';

function isUpload(value: FormDataEntryValue | null): value is File {
  return value instanceof File && value.size > 0;
}

export async function POST(request: NextRequest) {
  const session = await verifySession();
  if (!session) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const originError = rejectCrossSiteMutation(request);
  if (originError) return originError;

  const isAllowed = session.role === 'admin'
    || session.role === 'manager'
    || hasBusinessRole(session.tenantId, session.userId, 'finance');
  if (!isAllowed) return NextResponse.json({ error: '无权上传合同模板' }, { status: 403 });

  const requestLength = validateUploadContentLength(
    request.headers,
    MAX_CONTRACT_TEMPLATE_REQUEST_BYTES,
    '合同模板上传请求',
  );
  if (!requestLength.ok) {
    return NextResponse.json({ error: requestLength.error }, { status: requestLength.status });
  }

  let newFilePath: string | null = null;
  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const name = String(formData.get('name') ?? '');
    const category = String(formData.get('category') ?? 'business');
    const description = String(formData.get('description') ?? '');
    const contentTemplate = formData.get('contentTemplate')?.toString();
    const isDefault = formData.get('isDefault') === 'true';
    const id = formData.get('id')?.toString() || undefined;
    const numberPrefix = String(formData.get('numberPrefix') ?? 'HT');
    const dateFormat = String(formData.get('dateFormat') ?? 'YYYYMM') as ContractDateFormat;
    const seqDigits = Number(formData.get('seqDigits') ?? 3);
    const resetCycle = String(formData.get('resetCycle') ?? 'month') as 'year' | 'month' | 'never';

    if (!name.trim()) return NextResponse.json({ error: '模板名称不能为空' }, { status: 400 });
    const existing = id ? getContractTemplateById(session.tenantId, id) : null;
    if (id && !existing) return NextResponse.json({ error: '合同模板不存在' }, { status: 404 });
    if (!isUpload(file)) return NextResponse.json({ error: '请选择 Word 模板文件' }, { status: 400 });
    if (fileExceedsLimit(file, MAX_CONTRACT_TEMPLATE_BYTES)) {
      return NextResponse.json({ error: '模板文件大小不能超过 15MB' }, { status: 413 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    validateContractTemplateUpload(file, bytes);
    newFilePath = await writeContractTemplateFile(session.tenantId, bytes);

    const template = saveContractTemplate(session.tenantId, {
      id,
      name: name.trim(),
      category,
      description: description.trim() || undefined,
      contentTemplate,
      filePath: newFilePath,
      fileName: file.name,
      fileSize: file.size,
      isDefault,
      numberPrefix,
      dateFormat,
      seqDigits,
      resetCycle,
    }, session.userId);

    let warning: string | undefined;
    if (existing?.filePath && existing.filePath !== newFilePath) {
      try {
        await removeContractTemplateFile(session.tenantId, existing.filePath);
      } catch (error) {
        console.error('Failed to remove replaced contract template file', error);
        warning = '模板已更新，但旧文件清理失败';
      }
    }

    return NextResponse.json({ ok: true, template, warning });
  } catch (error) {
    if (newFilePath) {
      try {
        await removeContractTemplateFile(session.tenantId, newFilePath);
      } catch (cleanupError) {
        console.error('Failed to roll back contract template upload', cleanupError);
      }
    }
    const status = error instanceof ContractTemplateFileError || error instanceof RepositoryValidationError
      ? 400
      : error instanceof RepositoryConflictError
        ? 409
        : error instanceof RepositoryNotFoundError
          ? 404
          : 500;
    const message = error instanceof Error ? error.message : '上传保存失败';
    return NextResponse.json({ error: message }, { status });
  }
}
