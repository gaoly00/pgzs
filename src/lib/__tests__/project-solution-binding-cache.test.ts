import { afterEach, describe, expect, it } from 'vitest';

import {
  cacheProjectSolutionBinding,
  clearCachedProjectSolutionBinding,
  getCachedProjectSolutionBinding,
  resetProjectSolutionBindingCacheForTests,
} from '@/lib/project-solution-binding-cache';
import type { BindingResponse } from '@/components/workspace/project-solution-gate';

const binding = {
  binding: {
    projectId: 'project-1',
    tenantId: 'tenant-1',
    solutionVersionId: 'solution-1',
    contentVersionIds: [],
    workflowState: 'working',
    createdAt: '2026-07-22T00:00:00.000Z',
    updatedAt: '2026-07-22T00:00:00.000Z',
  },
  solutionVersion: null,
  contentVersions: [],
} as unknown as BindingResponse;

afterEach(() => resetProjectSolutionBindingCacheForTests());

describe('project solution binding cache', () => {
  it('returns cached binding synchronously and supports explicit invalidation', () => {
    expect(getCachedProjectSolutionBinding('project-1')).toBeNull();
    cacheProjectSolutionBinding('project-1', binding);
    expect(getCachedProjectSolutionBinding('project-1')).toBe(binding);
    clearCachedProjectSolutionBinding('project-1');
    expect(getCachedProjectSolutionBinding('project-1')).toBeNull();
  });
});
