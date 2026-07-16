import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
    Project,
    CreateProjectInput,
    BasicInfo,
    Conclusion,
    ValuationMethodKey,
    SalesAnchor,
    CustomFieldDef,
    ValuationConclusionResult,
} from '@/types';
import { getCellValue, getCellNumberValue } from '@/lib/excel-utils';
import { STANDARD_FIELDS } from '@/lib/valuation-schema';
import { apiGet, apiPost, apiPatch, apiDelete } from '@/lib/api-client';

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
    createProjectViaAPI: (data: CreateProjectInput) => Promise<string>;
    deleteProjectViaAPI: (id: string) => Promise<boolean>;
    updateProject: (id: string, patch: Partial<Pick<Project, 'name' | 'projectNumber' | 'projectType' | 'valuationDate' | 'propertyType' | 'gfa' | 'address'>>) => void;
    updateValuationMethods: (projectId: string, methods: ValuationMethodKey[]) => void;

    // FortuneSheet Hybrid Storage
    bindAnchor: (projectId: string, fieldKey: string, anchor: SalesAnchor) => void;
    unbindAnchor: (projectId: string, fieldKey: string) => void;
    updateSheetData: (projectId: string, sheetType: string, data: any) => void;

    // Custom Fields
    addCustomField: (projectId: string, field: CustomFieldDef) => void;
    removeCustomField: (projectId: string, fieldKey: string) => void;

    /** 
     * Extract Metrics:
     * Takes FRESH data snapshot, iterates ALL bound anchors (from STANDARD_FIELDS),
     * extracts values, and updates extractedMetrics. Set isDirty=true.
     */
    extractMetricsFromData: (projectId: string, data: any) => void;

    // Conclusion
    updateConclusion: (projectId: string, patch: Partial<ValuationConclusionResult>) => void;

    // BasicInfo
    updateBasicInfo: (projectId: string, patch: Partial<BasicInfo>) => void;

    // Report
    saveReportContent: (projectId: string, htmlContent: string) => void;
    generateReport: (projectId: string) => void;

    // Word 模板关联
    updateProjectTemplate: (projectId: string, templateId: string | undefined) => void;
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
                        console.warn('[store] 鍚屾椤圭洰琛ュ丁澶辫触:', result.error);
                    }
                }).catch((err) => {
                    console.warn('[store] 鍚屾椤圭洰琛ュ丁澶辫触:', err);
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
                        salesCompCases: serverProject.salesCompCases ?? [],
                        costItems: serverProject.costItems ?? [],
                        conclusion: serverProject.conclusion ?? {
                            selectedMethod: 'salesComp',
                            manualUnitPrice: null,
                            manualReason: '',
                        },
                        sheetData: serverProject.sheetData ?? {},
                        salesAnchors: serverProject.salesAnchors ?? {},
                        salesResult: serverProject.salesResult ?? { unitPrice: null, totalValue: null },
                        valuationConclusion: serverProject.valuationConclusion ?? {
                            methodWeights: {},
                            finalUnitPrice: null,
                            finalTotalPrice: null,
                            finalTotalPriceWan: null,
                            buildingArea: null,
                            activeMethods: [],
                        },
                        extractedMetrics: serverProject.extractedMetrics ?? {},
                        customFields: serverProject.customFields ?? [],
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

            // ---- Valuation Methods ----
            updateValuationMethods: (projectId, methods) => {
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({ ...p, valuationMethods: methods }),
                    ),
                }));
                syncProjectPatch(projectId, { valuationMethods: methods });
            },

            // ============================================================
            // FortuneSheet Hybrid Storage Actions
            // ============================================================

            bindAnchor: (projectId, fieldKey, anchor) => {
                const project = get().projects.find(p => p.id === projectId);
                const nextAnchors = { ...(project?.salesAnchors || {}), [fieldKey]: anchor };
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) => {
                        return setDirty({ ...p, salesAnchors: nextAnchors });
                    }),
                }));
                syncProjectPatch(projectId, { salesAnchors: nextAnchors });
            },

            unbindAnchor: (projectId, fieldKey) => {
                const project = get().projects.find(p => p.id === projectId);
                const nextAnchors = { ...(project?.salesAnchors || {}) };
                delete nextAnchors[fieldKey];
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) => {
                        return setDirty({ ...p, salesAnchors: nextAnchors });
                    }),
                }));
                syncProjectPatch(projectId, { salesAnchors: nextAnchors });
            },


            updateSheetData: (projectId, sheetType, data) => {
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) => {
                        const newSheets = { ...(p.sheetData || {}), [sheetType]: data };
                        return setDirty({ ...p, sheetData: newSheets });
                    }),
                }));
            },

            addCustomField: (projectId, field) => {
                const project = get().projects.find(p => p.id === projectId);
                const customFields = [...(project?.customFields || []), field];
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({
                            ...p,
                            customFields,
                        }),
                    ),
                }));
                syncProjectPatch(projectId, { customFields });
            },

            removeCustomField: (projectId, fieldKey) => {
                const project = get().projects.find(p => p.id === projectId);
                const nextAnchors = { ...(project?.salesAnchors || {}) };
                delete nextAnchors[fieldKey];
                const customFields = (project?.customFields || []).filter(f => f.key !== fieldKey);
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) => {
                        return setDirty({
                            ...p,
                            customFields,
                            salesAnchors: nextAnchors,
                        });
                    }),
                }));
                syncProjectPatch(projectId, { customFields, salesAnchors: nextAnchors });
            },

            extractMetricsFromData: (projectId, data) => {
                const project = get().projects.find(p => p.id === projectId);
                if (!project) return;

                const anchors = project.salesAnchors || {};
                const extracted: Record<string, string | number | null> = {};

                const allFields = [...STANDARD_FIELDS, ...(project.customFields || [])];

                allFields.forEach(field => {
                    const anchor = anchors[field.key];
                    if (!anchor) {
                        extracted[field.key] = null;
                        return;
                    }

                    let val: string | number | null = null;
                    if (field.valueType === 'number') {
                        val = getCellNumberValue(data, anchor.sheetId, anchor.r, anchor.c);
                    } else {
                        val = getCellValue(data, anchor.sheetId, anchor.r, anchor.c);
                        if (val !== null) val = String(val);
                    }
                    extracted[field.key] = val;
                });

                const legacyResult = { ...project.salesResult };
                if (extracted['subject_value_unit'] !== undefined) {
                    legacyResult.unitPrice = typeof extracted['subject_value_unit'] === 'number' ? extracted['subject_value_unit'] : null;
                }
                if (extracted['subject_value_total'] !== undefined) {
                    legacyResult.totalValue = typeof extracted['subject_value_total'] === 'number' ? extracted['subject_value_total'] : null;
                }

                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({
                            ...p,
                            extractedMetrics: extracted,
                            salesResult: legacyResult
                        })
                    ),
                }));
                syncProjectPatch(projectId, {
                    extractedMetrics: extracted,
                    salesResult: legacyResult,
                });
            },

            // ---- Conclusion ----
            updateConclusion: (projectId, patch) => {
                const project = get().projects.find(p => p.id === projectId);
                const valuationConclusion: ValuationConclusionResult = {
                    methodWeights: {},
                    finalUnitPrice: null,
                    finalTotalPrice: null,
                    finalTotalPriceWan: null,
                    buildingArea: null,
                    activeMethods: [],
                    ...(project?.valuationConclusion ?? {}),
                    ...patch,
                };
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({
                            ...p,
                            valuationConclusion,
                        }),
                    ),
                }));
                syncProjectPatch(projectId, {
                    valuationConclusion,
                } as Partial<Project>);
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

            // ---- Save Report Content ----
            saveReportContent: (projectId, htmlContent) => {
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({ ...p, reportContent: htmlContent }),
                    ),
                }));
                syncProjectPatch(projectId, { reportContent: htmlContent });
            },

            // ---- Generate Report ----
            generateReport: (projectId) => {
                const status = {
                    isDirty: false,
                    reportGeneratedAt: new Date().toISOString(),
                };
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) => ({
                        ...p,
                        status,
                        updatedAt: new Date().toISOString(),
                    })),
                }));
                syncProjectPatch(projectId, { status });
            },

            updateProjectTemplate: (projectId, templateId) => {
                set((state) => ({
                    projects: updateProjectInList(state.projects, projectId, (p) =>
                        setDirty({ ...p, templateId }),
                    ),
                }));
                syncProjectPatch(projectId, { templateId });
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
