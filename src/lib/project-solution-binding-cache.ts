'use client';

import type { BindingResponse } from '@/components/workspace/project-solution-gate';

const bindings = new Map<string, BindingResponse>();

export function getCachedProjectSolutionBinding(projectId: string): BindingResponse | null {
  return bindings.get(projectId) ?? null;
}

export function cacheProjectSolutionBinding(projectId: string, binding: BindingResponse): void {
  bindings.set(projectId, binding);
}

export function clearCachedProjectSolutionBinding(projectId: string): void {
  bindings.delete(projectId);
}

export function resetProjectSolutionBindingCacheForTests(): void {
  bindings.clear();
}
