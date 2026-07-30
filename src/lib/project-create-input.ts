import type {
  BasicInfo,
  CreateProjectInput,
  ProjectValuationType,
} from '@/types';

const PROJECT_TYPES = new Set<ProjectValuationType>([
  'market-value',
  'rent-evaluation',
  'land-value-added-tax',
]);

export class ProjectCreateInputError extends Error {}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function requiredText(value: unknown, label: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw new ProjectCreateInputError(`${label}不能为空`);
  return text;
}

function optionalText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface ParsedProjectCreateInput extends CreateProjectInput {
  projectType: ProjectValuationType;
  valuationDate: string;
  propertyType: string;
  address: string;
  basicInfo: BasicInfo;
}

export function parseProjectCreateInput(value: unknown): ParsedProjectCreateInput {
  const input = record(value);
  const projectType = input.projectType;
  if (typeof projectType !== 'string' || !PROJECT_TYPES.has(projectType as ProjectValuationType)) {
    throw new ProjectCreateInputError('请选择有效的业务类型');
  }

  const basicInfoInput = record(input.basicInfo);
  const clientInfoInput = record(basicInfoInput.clientInfo);
  const basicInfo: BasicInfo = {
    valuationPurpose: optionalText(basicInfoInput.valuationPurpose),
    clientInfo: {
      clientName: requiredText(clientInfoInput.clientName, '委托人名称'),
      clientContact: optionalText(clientInfoInput.clientContact),
      clientPhone: optionalText(clientInfoInput.clientPhone),
      clientAddress: optionalText(clientInfoInput.clientAddress),
    },
    notes: optionalText(basicInfoInput.notes),
  };

  return {
    name: requiredText(input.name, '项目名称'),
    projectNumber: requiredText(input.projectNumber, '项目编号'),
    projectType: projectType as ProjectValuationType,
    valuationDate: optionalText(input.valuationDate),
    propertyType: optionalText(input.propertyType),
    address: optionalText(input.address),
    gfa: typeof input.gfa === 'number' && Number.isFinite(input.gfa) ? input.gfa : null,
    valuationMethods: Array.isArray(input.valuationMethods) ? input.valuationMethods : [],
    basicInfo,
  };
}
