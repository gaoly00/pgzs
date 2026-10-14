/**
 * 前后端共享的 Project 类型
 *
 * 这是数据库的真实结构，前后端共用。
 * 前端 Project 在此基础上添加可选的客户端专属字段。
 */

export type ProjectValuationType =
  | 'market-value'
  | 'rent-evaluation'
  | 'land-value-added-tax'
  // legacy values kept for existing projects
  | 'real-estate'
  | 'land';

// ============================================================
// 基本信息 (BasicInfo) — 结构化估价对象基础数据
// ============================================================

export interface BasicInfoClient {
  clientType?: string;        // 委托方类型
  clientName?: string;        // 名称/姓名
  clientContact?: string;     // 联系人
  clientPhone?: string;       // 联系电话
  clientAddress?: string;     // 地址
}

export interface BasicInfoSubjectExt {
  landArea?: number | null;       // 土地面积
  plannedUse?: string;            // 规划用途
  certifiedUse?: string;          // 证载用途
  actualUse?: string;             // 实际用途
  buildingStructure?: string;     // 建筑结构
  totalFloors?: number | null;    // 总层数
  floorLevel?: string;            // 所在层数
  yearBuilt?: string;             // 建成年月
  orientation?: string;           // 朝向
  streetFrontage?: string;        // 临街状况
}

export interface BasicInfoCertificate {
  certType?: 'unified' | 'separate';

  // ── 不动产权证 (unified) ──
  certNo?: string;            // 不动产权证号
  owner?: string;             // 权利人
  coOwnership?: string;       // 共有情况
  rightType?: string;         // 权利类型
  rightNature?: string;       // 权利性质
  usage?: string;             // 用途
  location?: string;          // 坐落
  buildingArea?: number | null;
  landArea?: number | null;
  usageStartDate?: string;    // 土地使用权起始日期
  usageEndDate?: string;      // 土地使用权终止日期
  registrationDate?: string;  // 登记日期

  // ── 房产证 (separate — 房产证信息) ──
  houseCertNo?: string;
  houseOwner?: string;        // 房屋所有权人
  houseCoOwnership?: string;
  houseLocation?: string;     // 房屋坐落
  plannedUse?: string;        // 规划用途
  interiorArea?: number | null;
  houseRegDate?: string;      // 登记日期

  // ── 土地证 (separate — 土地证信息) ──
  landCertNo?: string;
  landOwner?: string;         // 土地使用权人
  landLocation?: string;      // 坐落
  landParcelNo?: string;      // 地号 / 宗地号
  mapSheetNo?: string;        // 图号
  landUseType?: string;       // 地类 / 用途
  landUseRightType?: string;
  landUseArea?: number | null;
  landEndDate?: string;       // 终止日期
  landRegDate?: string;       // 登记日期

  // ── 他项权利 ──
  encumbranceNote?: string;
}

export interface BasicInfo {
  valuationPurpose?: string;
  clientInfo?: BasicInfoClient;
  subjectExt?: BasicInfoSubjectExt;
  certificate?: BasicInfoCertificate;
  notes?: string;
  /** 各模块自定义字段：{ 模块key: { 字段名: 字段值 } } */
  sectionExtras?: Record<string, Record<string, string>>;
}

export interface SharedSalesResult {
    unitPrice: number | null;
    totalValue: number | null;
    status?: 'completed' | 'draft';
    method?: string;
    buildingArea?: number | null;
    updatedAt?: string;
    adjustedPrices?: Array<{
        caseId: string;
        caseName: string;
        coefficient: number;
        price: number;
    }>;
    weights?: Record<string, number>;
    weightingMethod?: string;
}

export interface SharedValuationConclusion {
    methodWeights: Record<string, number>;
    finalUnitPrice: number | null;
    finalTotalPrice: number | null;
    finalTotalPriceWan: number | null;
    buildingArea: number | null;
    activeMethods: string[];
    weightMode?: 'default-equal' | 'manual';
    updatedAt?: string;
}

export interface SharedProject {
    id: string;
    tenantId: string;
    /** 🚨 数据隔离红线：所有查询必须同时匹配 userId + tenantId */
    userId: string;
    /** 项目创建时冻结的组织归属，不随作业人后续调岗自动变化。 */
    organizationUnitId?: string;
    name: string;
    projectNumber?: string;
    projectType: ProjectValuationType;
    valuationDate: string;
    propertyType: string;
    gfa: number | null;
    address: string;
    valuationMethods: string[];
    salesAnchors: Record<string, any>;
    salesResult: SharedSalesResult;
    valuationConclusion: SharedValuationConclusion;
    extractedMetrics: Record<string, string | number | null>;
    customFields: Array<{ key: string; label: string; valueType: string; unit?: string }>;
    templateId?: string;
    reportContent?: string;
    status: { isDirty: boolean; reportGeneratedAt: string | null; phase?: string };
    basicInfo: BasicInfo;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
}

export type ProjectMaterialCategory =
  | 'ownership'      // 权属证件
  | 'contract'       // 委托合同
  | 'survey'         // 查勘资料
  | 'market'         // 市场资料
  | 'calculation'    // 测算依据
  | 'other';         // 其他

export const PROJECT_MATERIAL_CATEGORIES: Record<ProjectMaterialCategory, string> = {
  ownership: '权属证件',
  contract: '委托合同',
  survey: '查勘资料',
  market: '市场资料',
  calculation: '测算依据',
  other: '其他',
};

export const MAX_PROJECT_MATERIAL_QUOTA_BYTES = 50 * 1024 * 1024; // 50MB
export const MAX_SINGLE_MATERIAL_FILE_BYTES = 20 * 1024 * 1024; // 20MB

export type ProjectMaterialStatus = 'ready' | 'retired';

export type ProjectMaterial = {
  id: string;
  tenantId: string;
  projectId: string;
  fileName: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  category: ProjectMaterialCategory;
  remark: string | null;
  status: ProjectMaterialStatus;
  replacesMaterialId: string | null;
  uploadedBy: string;
  createdAt: string;
  retiredAt: string | null;
  retiredBy: string | null;
};

export type ProjectMaterialQuota = {
  usedBytes: number;
  maxBytes: number;
  fileCount: number;
};
