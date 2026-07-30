import { removeProjectDocumentFiles } from '@/lib/project-document-files';
import {
  bindProjectSolution,
  removeInitialProjectSolutionBinding,
} from '@/lib/repositories/project-workflow-repo';
import { initializeProjectFilesFromSolution } from '@/lib/solution-file-store';
import type { MethodKey } from '@/lib/solution-contract';
import type { ProjectSolutionBinding, SolutionFileDescriptor } from '@/types/institution-workflow';
import { createProject, deleteProject, type ServerProject } from '@/lib/repositories/project-repo';

export function initializeProjectSolutionBinding(input: {
  tenantId: string;
  projectId: string;
  solutionVersionId: string;
  contentVersionIds: string[];
  selectedMethods?: MethodKey[];
  methodReason?: string | null;
  boundBy: string;
  excel: SolutionFileDescriptor;
  word: SolutionFileDescriptor;
}): ProjectSolutionBinding {
  const binding = bindProjectSolution({
    tenantId: input.tenantId,
    projectId: input.projectId,
    solutionVersionId: input.solutionVersionId,
    contentVersionIds: input.contentVersionIds,
    selectedMethods: input.selectedMethods,
    methodReason: input.methodReason,
    boundBy: input.boundBy,
  });
  try {
    initializeProjectFilesFromSolution({
      tenantId: input.tenantId,
      projectId: input.projectId,
      solutionVersionId: input.solutionVersionId,
      excel: input.excel,
      word: input.word,
    });
    return binding;
  } catch (error) {
    try { removeProjectDocumentFiles(input.tenantId, input.projectId); } catch { /* preserve original error */ }
    try {
      removeInitialProjectSolutionBinding({
        tenantId: input.tenantId,
        projectId: input.projectId,
        removedBy: input.boundBy,
      });
    } catch { /* preserve original error */ }
    throw error;
  }
}

export function createProjectFromSolutionProfile(input: {
  tenantId: string;
  userId: string;
  project: ServerProject;
  solutionVersionId: string;
  contentVersionIds: string[];
  selectedMethods?: MethodKey[];
  methodReason?: string | null;
  excel: SolutionFileDescriptor;
  word: SolutionFileDescriptor;
}): ProjectSolutionBinding {
  createProject(input.tenantId, input.userId, input.project);
  try {
    return initializeProjectSolutionBinding({
      tenantId: input.tenantId,
      projectId: input.project.id,
      solutionVersionId: input.solutionVersionId,
      contentVersionIds: input.contentVersionIds,
      selectedMethods: input.selectedMethods,
      methodReason: input.methodReason,
      boundBy: input.userId,
      excel: input.excel,
      word: input.word,
    });
  } catch (error) {
    try { removeProjectDocumentFiles(input.tenantId, input.project.id); } catch { /* preserve original error */ }
    try { deleteProject(input.tenantId, input.project.id, input.userId); } catch { /* preserve original error */ }
    throw error;
  }
}
