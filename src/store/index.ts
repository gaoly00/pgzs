import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
    Project,
    CreateProjectInput,
    BasicInfo,
} from '@/types';
import { apiGet, apiPost, apiPatch, apiDelete } from '@/lib/api-client';
import type { MethodKey } from '@/lib/solution-contract';

interface ProjectSolutionSelection {
    solutionVersionId: string;
    selectedMethods?: MethodKey[];
    methodReason?: string;
}

// ============================================================
// Store Interface
// ============================================================

interface SmartValState {
    // 用户命名空间
    currentUserId: string | null;

    // 项目列表（从 API 加载，不再持久化到 localStorage）
    projects: Project[];

    // 用户管理
    setCurrentUser: (userId: string) => void;
    logoutUser: () => void;

    // ---- 服务端同步 ----
    loadProjectsFromServer: () => Promise<void>;
    syncProjectToServer: (projectId: string) => Promise<void>;

    // ---- Actions ----
    createProjectViaAPI: (data: CreateProjectInput & ProjectSolutionSelection) => Promise<string>;
    deleteProjectViaAPI: (id: string) => Promise<boolean>;
    updateProject: (id: string, patch: Partial<Pick<Project, 'name' | 'projectNumber' | 'projectType' | 'valuationDate' | 'propertyType' | 'gfa' | 'address'>>) => void;

    // BasicInfo
    updateBasicInfo: (projectId: string, patch: Partial<BasicInfo>) => void;
}

// ============================================================
// Helpers
// ============================================================


function setDirty(project: Project): Project {
    return {
        ...project,
        status: { ...project.status, isDirty: true },
        updatedAt: new Date().toISOString(),
    };
}

function updateProjectInList(
    projects: Project[],
    projectId: string,
    updater: (p: Project) => Project,
): Project[] {
    return projects.map((p) => (p.id === projectId ? updater(p) : p));
}

// ============================================================
// Store
// ============================================================

export const useSmartValStore = create<SmartValState>()(
    persist(
        (set, get) => {
            const syncProjectPatch = (projectId: string, patch: Partial<Project>) => {
                void apiPatch(`/api/projects/${projectId}`, patch).then((result) => {
                    if (!result.ok) {
                        console.warn('[store] 同步项目补丁失败:', result.error);
                    }
                }).catch((err) => {
                    console.warn('[store] 同步项目补丁失败:', err);
                });
            };

            return ({
            currentUserId: null,
            projects: [],

            setCurrentUser: (userId: string) => {
                set({ currentUserId: userId });
            },

            logoutUser: () => {
                set({ currentUserId: null, projects: [] });
            },

            // ============================================================
            // 服务端同步
            // ============================================================

            loadProjectsFromServer: async () => {
                try {
                    const result = await apiGet<{ projects: Project[] }>('/api/projects');
                    if (result.ok && Array.isArray(result.data.projects)) {
                        set({ projects: result.data.projects });
                    }
                } catch (err) {
                    console.warn('[store] 从服务端加载项目失败，使用本地缓存:', err);
                }
            },

            syncProjectToServer: async (projectId: string) => {
                const project = get().projects.find(p => p.id === projectId);
                if (!project) return;

                try {
                    await apiPatch(`/api/projects/${projectId}`, project);
                } catch (err) {
                    console.warn('[store] 同步项目到服务端失败:', err);
                }
            },

            // ---- Create Project (API 版本) ----
            createProjectViaAPI: async (data) => {
                const result = await apiPost<{ project: any }>('/api/projects', data);
                if (result.ok && result.data.project) {
                    const serverProject = result.data.project;
                    const fullProject: Project = {
                        ...serverProject,
                        status: serverProject.status ?? { isDirty: false, reportGeneratedAt: null },
                        basicInfo: serverProject.basicInfo ?? {},
                    };
                    set((state) => ({
                        projects: [...state.projects, fullProject],
                    }));
                    return fullProject.id;
                }
                throw new Error(!result.ok ? result.error : '创建项目失败');
            },

            // ---- Delete Project (API + 本地缓存同步) ----
            deleteProjectViaAPI: async (id) => {
                const result = await apiDelete(`/api/projects/${id}`);
                if (result.ok) {
                    set((state) => ({
                        projects: state.projects.filter((p) => p.id !== id),
                    }));
                    return true;
                }
                return false;
            },

            // ---- Update Project ----
            updateProject: (id, patch) => {
                set((state) => ({
                    projects: updateProjectInList(state.projects, id, (p) =>
                        setDirty({ ...p, ...patch }),
                    ),
                }));
                syncProjectPatch(id, patch);
            },

            // ---- BasicInfo ----
            updateBasicInfo: (projectId, patch) => {
                const project = get().projects.find(p => p.id === projectId);
                const basicInfo = { ...(project?.basicInfo || {}), ...patch };
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({
                            ...p,
                            basicInfo,
                        }),
                    ),
                }));
                syncProjectPatch(projectId, { basicInfo });
            },

        })},
        {
            name: 'smartval.store.v3',
            storage: createJSONStorage(() => localStorage),
            // 仅持久化 userId，项目数据从 API 加载
            partialize: (state) => ({
                currentUserId: state.currentUserId,
            }),
            // 水合时只恢复 userId
            onRehydrateStorage: () => (state) => {
                if (state && state.currentUserId) {
                    // 项目数据将由 AuthHydration 从 API 加载
                }
            },
            skipHydration: true,
        },
    ),
);
