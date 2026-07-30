import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { removeProjectDocumentFiles } from '@/lib/project-document-files';

const documentRoot = path.join(process.cwd(), 'data', 'documents');
const createdTenantRoots: string[] = [];

afterEach(() => {
  createdTenantRoots.splice(0).forEach((tenantRoot) => {
    rmSync(tenantRoot, { recursive: true, force: true });
  });
});

describe('project document cleanup', () => {
  it('removes only the requested tenant and project directory', () => {
    const tenant = `cleanup-tenant-${randomUUID()}`;
    const otherTenant = `cleanup-tenant-${randomUUID()}`;
    const project = `cleanup-project-${randomUUID()}`;
    const sibling = `cleanup-project-${randomUUID()}`;
    const target = path.join(documentRoot, tenant, project);
    const siblingDir = path.join(documentRoot, tenant, sibling);
    const otherTenantDir = path.join(documentRoot, otherTenant, project);
    createdTenantRoots.push(path.join(documentRoot, tenant), path.join(documentRoot, otherTenant));
    for (const dir of [target, siblingDir, otherTenantDir]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, 'marker.txt'), dir);
    }

    removeProjectDocumentFiles(tenant, project);

    expect(existsSync(target)).toBe(false);
    expect(existsSync(siblingDir)).toBe(true);
    expect(existsSync(otherTenantDir)).toBe(true);
    expect(() => removeProjectDocumentFiles('../outside', project)).toThrow('标识无效');
  });
});
