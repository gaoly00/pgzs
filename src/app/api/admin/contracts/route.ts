import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';
import {
  getContractTemplates,
  getContractTemplateById,
  saveContractTemplate,
  deleteContractTemplate,
  getContractNumberRule,
  updateContractNumberRule,
} from '@/lib/repositories/contract-repo';
import { hasBusinessRole } from '@/lib/organization-store';
import { removeContractTemplateFile } from '@/lib/contract-template-files';
import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';

function canManageContracts(session: { tenantId: string; userId: string; role: string }): boolean {
  return session.role === 'admin'
    || session.role === 'manager'
    || hasBusinessRole(session.tenantId, session.userId, 'finance');
}

export async function GET(request: NextRequest) {
  const session = await verifySession();
  if (!session) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  const templates = getContractTemplates(session.tenantId);
  const numberRule = getContractNumberRule(session.tenantId);

  return NextResponse.json({
    templates,
    numberRule,
    canManage: canManageContracts(session),
  });
}

export async function POST(request: NextRequest) {
  const session = await verifySession();
  if (!session) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  const originError = rejectCrossSiteMutation(request);
  if (originError) return originError;

  const isAllowed = canManageContracts(session);
  if (!isAllowed) {
    return NextResponse.json({ error: '无权配置合同模板与规则' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { action } = body;

    if (action === 'save_template') {
      const template = saveContractTemplate(session.tenantId, {
        id: body.id,
        name: body.name,
        category: body.category,
        description: body.description,
        content: body.content ?? body.contentTemplate,
        isDefault: body.isDefault,
        numberPrefix: body.numberPrefix,
        dateFormat: body.dateFormat,
        seqDigits: body.seqDigits,
        resetCycle: body.resetCycle,
      }, session.userId);
      return NextResponse.json({ ok: true, template });
    }

    if (action === 'delete_template') {
      if (!body.id) {
        return NextResponse.json({ error: '模板ID不能为空' }, { status: 400 });
      }
      const template = getContractTemplateById(session.tenantId, body.id);
      if (!template) return NextResponse.json({ error: '合同模板不存在' }, { status: 404 });
      deleteContractTemplate(session.tenantId, body.id);
      let warning: string | undefined;
      if (template.filePath) {
        try {
          await removeContractTemplateFile(session.tenantId, template.filePath);
        } catch (error) {
          console.error('Failed to remove deleted contract template file', error);
          warning = '模板记录已删除，但文件清理失败';
        }
      }
      return NextResponse.json({ ok: true, warning });
    }

    if (action === 'update_number_rule') {
      const rule = updateContractNumberRule(session.tenantId, {
        prefix: body.prefix,
        dateFormat: body.dateFormat,
        seqDigits: body.seqDigits,
        resetCycle: body.resetCycle,
      });
      return NextResponse.json({ ok: true, rule });
    }

    return NextResponse.json({ error: '未知操作' }, { status: 400 });
  } catch (error) {
    const status = error instanceof RepositoryConflictError
      ? 409
      : error instanceof RepositoryNotFoundError
        ? 404
        : error instanceof RepositoryValidationError
          ? 400
          : 500;
    const message = error instanceof Error ? error.message : '操作失败';
    return NextResponse.json({ error: message }, { status });
  }
}
