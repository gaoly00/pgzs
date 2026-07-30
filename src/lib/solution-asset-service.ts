import {
  deleteDraftSolutionVersion,
  getSolutionVersion,
  updateDraftSolutionVersion,
} from '@/lib/repositories/solution-version-repo';
import {
  ImmutableVersionError,
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';
import {
  stageDraftSolutionAssetDeletion,
  stageDraftSolutionAssetWrite,
  type SolutionAssetKind,
  type StagedDraftSolutionAssetWrite,
} from '@/lib/solution-file-store';
import type { SolutionVersion } from '@/types/institution-workflow';

export interface DraftSolutionAssetReplacement {
  fileName: string;
  bytes: Buffer;
}

export interface ReplaceDraftSolutionAssetsInput {
  excel?: DraftSolutionAssetReplacement & {
    contract: unknown;
    preflightRules: unknown;
  };
  word?: DraftSolutionAssetReplacement;
}

function rollbackWrites(stagedWrites: StagedDraftSolutionAssetWrite[], cause: unknown): never {
  const rollbackErrors: unknown[] = [];
  for (const staged of [...stagedWrites].reverse()) {
    try {
      staged.rollback();
    } catch (error) {
      rollbackErrors.push(error);
    }
  }
  if (rollbackErrors.length > 0) {
    throw new AggregateError([cause, ...rollbackErrors], '方案文件保存失败，且新文件回滚失败');
  }
  throw cause;
}

export function replaceDraftSolutionAssets(
  tenantId: string,
  solutionVersionId: string,
  input: ReplaceDraftSolutionAssetsInput,
): { solution: SolutionVersion; cleanupPending: boolean } {
  const existing = getSolutionVersion(tenantId, solutionVersionId);
  if (!existing) throw new RepositoryNotFoundError('方案版本不存在');
  if (existing.status !== 'draft') throw new ImmutableVersionError('只有草稿方案可以替换母版文件');
  if (!input.excel && !input.word) throw new RepositoryValidationError('请上传 Excel 或 Word 母版文件');

  const stagedWrites: StagedDraftSolutionAssetWrite[] = [];
  const patch: Parameters<typeof updateDraftSolutionVersion>[2] = {};
  try {
    if (input.excel) {
      const staged = stageDraftSolutionAssetWrite(
        tenantId,
        solutionVersionId,
        'excel',
        input.excel.fileName,
        input.excel.bytes,
      );
      stagedWrites.push(staged);
      patch.excel = staged.file;
      patch.contract = input.excel.contract;
      patch.preflightRules = input.excel.preflightRules;
    }
    if (input.word) {
      const staged = stageDraftSolutionAssetWrite(
        tenantId,
        solutionVersionId,
        'word',
        input.word.fileName,
        input.word.bytes,
      );
      stagedWrites.push(staged);
      patch.word = staged.file;
    }
  } catch (error) {
    rollbackWrites(stagedWrites, error);
  }

  let updated: SolutionVersion;
  try {
    updated = updateDraftSolutionVersion(tenantId, solutionVersionId, patch);
  } catch (error) {
    rollbackWrites(stagedWrites, error);
  }
  stagedWrites.forEach((staged) => staged.commit());

  let cleanupPending = false;
  const replacements: Array<[
    SolutionAssetKind,
    SolutionVersion[SolutionAssetKind],
    SolutionVersion[SolutionAssetKind],
  ]> = [
    ['excel', existing.excel, input.excel ? updated.excel : null],
    ['word', existing.word, input.word ? updated.word : null],
  ];
  for (const [kind, previous, replacement] of replacements) {
    if (!previous || !replacement || previous.storagePath === replacement.storagePath) continue;
    try {
      const staged = stageDraftSolutionAssetDeletion({
        tenantId,
        solutionVersionId,
        kind,
        file: previous,
      });
      staged.commit();
    } catch {
      cleanupPending = true;
    }
  }
  return { solution: updated, cleanupPending };
}

export function deleteDraftSolution(
  tenantId: string,
  solutionVersionId: string,
): { cleanupPending: boolean } {
  const solution = getSolutionVersion(tenantId, solutionVersionId);
  if (!solution) throw new RepositoryNotFoundError('方案版本不存在');
  if (solution.status !== 'draft') throw new ImmutableVersionError('只有未发布的方案草稿可以删除');

  const stagedDeletions: Array<ReturnType<typeof stageDraftSolutionAssetDeletion>> = [];
  try {
    for (const kind of ['excel', 'word'] as const) {
      const file = solution[kind];
      if (!file) continue;
      stagedDeletions.push(stageDraftSolutionAssetDeletion({
        tenantId,
        solutionVersionId,
        kind,
        file,
      }));
    }
  } catch (error) {
    for (const staged of [...stagedDeletions].reverse()) staged.rollback();
    throw new RepositoryConflictError(error instanceof Error ? error.message : '方案草稿文件状态不一致');
  }

  try {
    deleteDraftSolutionVersion(tenantId, solutionVersionId);
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const staged of [...stagedDeletions].reverse()) {
      try {
        staged.rollback();
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length > 0) {
      throw new AggregateError([error, ...rollbackErrors], '方案草稿删除失败，且文件恢复失败');
    }
    throw error;
  }

  let cleanupPending = false;
  for (const staged of stagedDeletions) {
    try {
      staged.commit();
    } catch {
      cleanupPending = true;
    }
  }
  return { cleanupPending };
}

export function deleteDraftSolutionAsset(
  tenantId: string,
  solutionVersionId: string,
  kind: SolutionAssetKind,
): { solution: SolutionVersion; cleanupPending: boolean } {
  const solution = getSolutionVersion(tenantId, solutionVersionId);
  if (!solution) throw new RepositoryNotFoundError('方案版本不存在');
  if (solution.status !== 'draft') throw new ImmutableVersionError('只有草稿方案可以删除母版文件');
  const file = solution[kind];
  if (!file) throw new RepositoryNotFoundError('方案尚未上传该文件');

  let staged: ReturnType<typeof stageDraftSolutionAssetDeletion>;
  try {
    staged = stageDraftSolutionAssetDeletion({
      tenantId,
      solutionVersionId,
      kind,
      file,
    });
  } catch (error) {
    throw new RepositoryConflictError(error instanceof Error ? error.message : '方案草稿文件状态不一致');
  }
  let updated: SolutionVersion;
  try {
    updated = updateDraftSolutionVersion(tenantId, solutionVersionId, { [kind]: null });
  } catch (error) {
    try {
      staged.rollback();
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], '方案文件元数据更新失败，且暂存文件恢复失败');
    }
    throw error;
  }

  try {
    staged.commit();
    return { solution: updated, cleanupPending: false };
  } catch {
    return { solution: updated, cleanupPending: true };
  }
}
