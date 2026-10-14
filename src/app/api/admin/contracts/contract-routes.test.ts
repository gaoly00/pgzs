import { randomUUID } from 'crypto';
import { rmdir } from 'fs/promises';
import PizZip from 'pizzip';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { verifySession } from '@/lib/auth/session';
import { createUser } from '@/lib/auth/store';
import { getContractTemplateRoot, removeContractTemplateFile } from '@/lib/contract-template-files';
import { getDb } from '@/lib/db';
import { createProject, type ServerProject } from '@/lib/repositories/project-repo';
import {
  createContract,
  getContractTemplateById,
  listContractTemplates,
  saveContractTemplate,
} from '@/lib/repositories/contract-repo';
import { GET as downloadTemplate } from './templates/[id]/download/route';
import { POST as uploadTemplate } from './templates/upload/route';
import { GET, POST } from './route';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));

const suffix = randomUUID();
const tenantId = `contract-route-${suffix}`;
const userId = `contract-route-user-${suffix}`;
const projectId = `contract-route-project-${suffix}`;

function session(role = 'admin', selectedTenantId = tenantId, selectedUserId = userId) {
  return { tenantId: selectedTenantId, userId: selectedUserId, role };
}

function project(): ServerProject {
  const now = new Date().toISOString();
  return {
    id: projectId,
    tenantId,
    userId,
    name: '合同接口测试项目',
    projectType: 'market-value',
    valuationDate: '2026-08-23',
    propertyType: '住宅',
    gfa: null,
    address: '测试地址',
    valuationMethods: [],
    salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: { methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null, buildingArea: null, activeMethods: [] },
    extractedMetrics: {},
    customFields: [],
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  };
}

function filePart(bytes: Buffer): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}

describe('contract administration routes', () => {
  beforeEach(() => {
    const now = new Date().toISOString();
    getDb().prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, '合同接口机构', now);
    createUser({ id: userId, username: userId, displayName: '合同管理员', passwordHash: 'hash', role: 'admin', tenantId, createdAt: now });
    createProject(tenantId, userId, project());
    vi.mocked(verifySession).mockResolvedValue(session() as never);
  });

  afterEach(async () => {
    const db = getDb();
    for (const template of listContractTemplates(tenantId)) {
      if (template.filePath) {
        await removeContractTemplateFile(tenantId, template.filePath).catch(() => undefined);
      }
    }
    db.prepare('DELETE FROM project_contracts WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM contract_templates WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(tenantId);
    await rmdir(getContractTemplateRoot(tenantId)).catch(() => undefined);
    vi.clearAllMocks();
  });

  it('returns read-only management state to a non-manager and rejects mutation', async () => {
    vi.mocked(verifySession).mockResolvedValue(session('reviewer') as never);

    const readResponse = await GET(new NextRequest('http://localhost/api/admin/contracts'));
    expect(readResponse.status).toBe(200);
    expect(await readResponse.json()).toMatchObject({ canManage: false });

    const writeResponse = await POST(new NextRequest('http://localhost/api/admin/contracts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'save_template', name: '无权模板' }),
    }));
    expect(writeResponse.status).toBe(403);
  });

  it('rejects deletion when a project contract references the template', async () => {
    const template = saveContractTemplate(tenantId, { name: '已引用模板' }, userId);
    createContract(tenantId, {
      projectId,
      templateId: template.id,
      contractName: '已引用合同',
      clientName: '委托人',
      createdBy: userId,
    });

    const response = await POST(new NextRequest('http://localhost/api/admin/contracts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete_template', id: template.id }),
    }));
    expect(response.status).toBe(409);
    expect(getContractTemplateById(tenantId, template.id)).not.toBeNull();
  });

  it('rejects a regular ZIP renamed to DOCX', async () => {
    const zipBytes = new PizZip().file('notes.txt', 'not word').generate({ type: 'nodebuffer' });
    const formData = new FormData();
    formData.append('name', '伪造模板');
    formData.append('file', new File([filePart(zipBytes)], 'fake.docx', { type: 'application/zip' }));

    const request = new NextRequest('http://localhost/api/admin/contracts/templates/upload', {
      method: 'POST',
      headers: { 'Content-Length': String(zipBytes.length + 1024) },
    });
    vi.spyOn(request, 'formData').mockResolvedValue(formData);
    const response = await uploadTemplate(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('非法或损坏') });
  });

  it('stores a valid DOCX and blocks a stored path outside the tenant directory', async () => {
    const bytes = new PizZip()
      .file('[Content_Types].xml', '<Types />')
      .file('word/document.xml', '<w:document />')
      .generate({ type: 'nodebuffer' });
    const formData = new FormData();
    formData.append('name', '有效模板');
    formData.append('file', new File([filePart(bytes)], 'valid.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }));

    const request = new NextRequest('http://localhost/api/admin/contracts/templates/upload', {
      method: 'POST',
      headers: { 'Content-Length': String(bytes.length + 1024) },
    });
    vi.spyOn(request, 'formData').mockResolvedValue(formData);
    const uploadResponse = await uploadTemplate(request);
    expect(uploadResponse.status).toBe(200);
    const uploaded = (await uploadResponse.json()).template;
    expect(uploaded.filePath).toContain(`data/templates/contracts/${tenantId}/`);

    const unsafe = saveContractTemplate(tenantId, {
      name: '非法路径模板',
      filePath: 'package.json',
      fileName: 'unsafe.docx',
    }, userId);
    const downloadResponse = await downloadTemplate(
      new NextRequest(`http://localhost/api/admin/contracts/templates/${unsafe.id}/download`),
      { params: Promise.resolve({ id: unsafe.id }) },
    );
    expect(downloadResponse.status).toBe(400);

    await removeContractTemplateFile(tenantId, uploaded.filePath);
  });
});
