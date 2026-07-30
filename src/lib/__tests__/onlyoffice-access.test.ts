import { describe, expect, it } from 'vitest';

import {
  getOnlyOfficeEditAccess,
  getOnlyOfficeEditorAccess,
  isOnlyOfficeMutation,
} from '@/lib/onlyoffice-access';

describe('ONLYOFFICE project edit access', () => {
  it('keeps reviewers read-only while review is pending', () => {
    const access = getOnlyOfficeEditAccess({
      role: 'reviewer',
      workflowState: 'review_pending',
      isProjectOwner: false,
    });

    expect(access).toEqual({
      canEditReport: false,
      canEditCalculation: false,
      canReviewReport: false,
    });
    expect(getOnlyOfficeEditorAccess(access.canEditReport)).toEqual({
      permissions: { edit: false, review: false, comment: false },
      mode: 'view',
    });
  });

  it('keeps managers read-only during review and final review', () => {
    for (const workflowState of ['review_pending', 'final_pending'] as const) {
      const access = getOnlyOfficeEditAccess({
        role: 'manager',
        workflowState,
        isProjectOwner: false,
      });

      expect(access.canEditReport).toBe(false);
      expect(access.canEditCalculation).toBe(false);
      expect(access.canReviewReport).toBe(false);
    }
  });

  it('allows project operators to edit invalidated project files', () => {
    const owner = getOnlyOfficeEditAccess({
      role: 'valuer',
      workflowState: 'invalidated',
      isProjectOwner: true,
    });
    const manager = getOnlyOfficeEditAccess({
      role: 'manager',
      workflowState: 'invalidated',
      isProjectOwner: false,
    });

    expect(owner.canEditReport).toBe(true);
    expect(owner.canEditCalculation).toBe(true);
    expect(manager.canEditReport).toBe(true);
    expect(getOnlyOfficeEditorAccess(owner.canEditReport)).toEqual({
      permissions: { edit: true, review: false, comment: true },
      mode: 'edit',
    });
  });

  it('lets operators accept or reject Word revisions after review returns', () => {
    for (const workflowState of ['review_returned', 'final_returned'] as const) {
      const access = getOnlyOfficeEditAccess({
        role: 'valuer',
        workflowState,
        isProjectOwner: true,
      });

      expect(access.canEditReport).toBe(true);
      expect(access.canEditCalculation).toBe(true);
      expect(access.canReviewReport).toBe(true);
      expect(getOnlyOfficeEditorAccess(access.canEditReport, access.canReviewReport)).toEqual({
        permissions: { edit: true, review: true, comment: true },
        mode: 'edit',
      });
    }
  });

  it('never grants operate access to reviewers or non-owner valuers', () => {
    for (const input of [
      { role: 'reviewer' as const, workflowState: 'working' as const, isProjectOwner: true },
      { role: 'reviewer' as const, workflowState: 'invalidated' as const, isProjectOwner: true },
      { role: 'valuer' as const, workflowState: 'working' as const, isProjectOwner: false },
    ]) {
      const access = getOnlyOfficeEditAccess(input);
      expect(access.canEditReport).toBe(false);
      expect(access.canEditCalculation).toBe(false);
      expect(access.canReviewReport).toBe(false);
    }
  });

  it('distinguishes save callbacks from read-only session callbacks', () => {
    expect(isOnlyOfficeMutation(1)).toBe(false);
    expect(isOnlyOfficeMutation(2)).toBe(false);
    expect(isOnlyOfficeMutation(2, 'http://document-server/cache/report.docx')).toBe(true);
    expect(isOnlyOfficeMutation(6, 'http://document-server/cache/report.docx')).toBe(true);
  });
});
