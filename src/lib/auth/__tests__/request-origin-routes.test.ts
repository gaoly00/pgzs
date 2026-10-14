import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { POST as manageContracts } from '@/app/api/admin/contracts/route';
import { POST as uploadContractTemplate } from '@/app/api/admin/contracts/templates/upload/route';
import { POST as updateProjectContract } from '@/app/api/projects/[id]/contract/route';
import { POST as uploadMaterial } from '@/app/api/projects/[id]/materials/route';
import { PATCH as updateMaterial } from '@/app/api/projects/[id]/materials/[materialId]/route';
import { POST as retireMaterial } from '@/app/api/projects/[id]/materials/[materialId]/retire/route';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';
import { verifySession } from '@/lib/auth/session';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));

function crossSiteRequest(url: string, method: string): NextRequest {
    return new NextRequest(url, {
        method,
        headers: {
            origin: 'https://attacker.example',
            'sec-fetch-site': 'cross-site',
        },
    });
}

describe('authenticated mutation origin guard', () => {
    it('allows requests without browser origin metadata for compatible non-browser clients', () => {
        expect(rejectCrossSiteMutation(new NextRequest('http://localhost/api/example', {
            method: 'POST',
        }))).toBeNull();
    });

    it('rejects browser cross-site writes across contract, template, and material routes', async () => {
        vi.mocked(verifySession).mockResolvedValue({
            userId: 'origin-user',
            username: 'origin-user',
            role: 'admin',
            tenantId: 'origin-tenant',
        });
        const projectContext = { params: Promise.resolve({ id: 'origin-project' }) };
        const materialContext = {
            params: Promise.resolve({ id: 'origin-project', materialId: 'origin-material' }),
        };

        const responses = await Promise.all([
            manageContracts(crossSiteRequest('http://localhost/api/admin/contracts', 'POST')),
            uploadContractTemplate(crossSiteRequest('http://localhost/api/admin/contracts/templates/upload', 'POST')),
            updateProjectContract(crossSiteRequest('http://localhost/api/projects/origin-project/contract', 'POST'), projectContext),
            uploadMaterial(crossSiteRequest('http://localhost/api/projects/origin-project/materials', 'POST'), projectContext),
            updateMaterial(crossSiteRequest('http://localhost/api/projects/origin-project/materials/origin-material', 'PATCH'), materialContext),
            retireMaterial(crossSiteRequest('http://localhost/api/projects/origin-project/materials/origin-material/retire', 'POST'), materialContext),
        ]);

        expect(responses.map((response) => response.status)).toEqual([403, 403, 403, 403, 403, 403]);
        for (const response of responses) {
            expect(await response.json()).toEqual({ error: '请求来源验证失败' });
        }
    });
});
