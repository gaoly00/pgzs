import type { SolutionFileDescriptor } from '@/types/institution-workflow';

export const METHOD_KEYS = [
  'sales-comp',
  'cost-approach',
  'income-approach',
] as const;

export type MethodKey = (typeof METHOD_KEYS)[number];

export const METHOD_LABELS: Record<MethodKey, string> = {
  'sales-comp': '比较法',
  'cost-approach': '成本法',
  'income-approach': '收益法',
};

export interface CompiledProfileDescriptor {
  excel: SolutionFileDescriptor;
  word: SolutionFileDescriptor;
}

export interface MethodProfile {
  id: string;
  label: string;
  selectedMethods: MethodKey[];
  compiled?: CompiledProfileDescriptor;
}

export interface SolutionContractV1 {
  schemaVersion: 1;
  legacyContract: unknown;
}

export interface SolutionContractV2 {
  schemaVersion: 2;
  supportedMethods: MethodKey[];
  profiles: MethodProfile[];
  [key: string]: unknown;
}

export type SolutionContract = SolutionContractV1 | SolutionContractV2;

export interface ValidatedMethodSelection {
  methodProfileId: string;
  selectedMethods: MethodKey[];
  methodReason: string | null;
  profile: MethodProfile;
}

export class SolutionContractValidationError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isMethodKey(value: unknown): value is MethodKey {
  return typeof value === 'string' && (METHOD_KEYS as readonly string[]).includes(value);
}

function normalizeMethods(methods: readonly MethodKey[]): MethodKey[] {
  const selected = new Set(methods);
  return METHOD_KEYS.filter((method) => selected.has(method));
}

function parseFileDescriptor(value: unknown): SolutionFileDescriptor | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.fileName !== 'string'
    || typeof value.storagePath !== 'string'
    || typeof value.sha256 !== 'string'
    || typeof value.size !== 'number'
    || !Number.isFinite(value.size)
    || value.size < 0
  ) return null;
  return {
    fileName: value.fileName,
    storagePath: value.storagePath,
    sha256: value.sha256,
    size: value.size,
  };
}

export function createMethodProfileId(methods: readonly MethodKey[]): string {
  return normalizeMethods(methods).join('+');
}

export function generateMethodProfiles(supportedMethods: readonly MethodKey[]): MethodProfile[] {
  const supported = normalizeMethods(supportedMethods);
  const profiles: MethodProfile[] = [];
  for (let size = 1; size <= Math.min(2, supported.length); size += 1) {
    for (let first = 0; first < supported.length; first += 1) {
      if (size === 1) {
        const selectedMethods = [supported[first]];
        profiles.push({
          id: createMethodProfileId(selectedMethods),
          label: METHOD_LABELS[selectedMethods[0]],
          selectedMethods,
        });
        continue;
      }
      for (let second = first + 1; second < supported.length; second += 1) {
        const selectedMethods = [supported[first], supported[second]];
        profiles.push({
          id: createMethodProfileId(selectedMethods),
          label: selectedMethods.map((method) => METHOD_LABELS[method]).join(' + '),
          selectedMethods,
        });
      }
    }
  }
  return profiles;
}

function parseProfile(value: unknown, supportedMethods: readonly MethodKey[]): MethodProfile | null {
  if (!isRecord(value) || !Array.isArray(value.selectedMethods)) return null;
  const methods = value.selectedMethods.filter(isMethodKey);
  const selectedMethods = normalizeMethods(methods);
  if (
    methods.length !== value.selectedMethods.length
    || selectedMethods.length !== methods.length
    || selectedMethods.length < 1
    || selectedMethods.length > 2
    || selectedMethods.some((method) => !supportedMethods.includes(method))
  ) return null;
  const id = createMethodProfileId(selectedMethods);
  if (value.id !== id) return null;

  let compiled: CompiledProfileDescriptor | undefined;
  if (isRecord(value.compiled)) {
    const excel = parseFileDescriptor(value.compiled.excel);
    const word = parseFileDescriptor(value.compiled.word);
    if (excel && word) compiled = { excel, word };
  }
  return {
    id,
    label: typeof value.label === 'string' && value.label.trim()
      ? value.label.trim()
      : selectedMethods.map((method) => METHOD_LABELS[method]).join(' + '),
    selectedMethods,
    ...(compiled ? { compiled } : {}),
  };
}

export function parseSolutionContract(value: unknown): SolutionContract {
  if (!isRecord(value) || value.schemaVersion !== 2 || !Array.isArray(value.supportedMethods)) {
    return { schemaVersion: 1, legacyContract: value };
  }
  const rawMethods = value.supportedMethods.filter(isMethodKey);
  const supportedMethods = normalizeMethods(rawMethods);
  if (
    rawMethods.length !== value.supportedMethods.length
    || supportedMethods.length !== rawMethods.length
    || supportedMethods.length < 1
  ) {
    return { schemaVersion: 1, legacyContract: value };
  }
  const profiles = Array.isArray(value.profiles)
    ? value.profiles
      .map((profile) => parseProfile(profile, supportedMethods))
      .filter((profile): profile is MethodProfile => profile !== null)
    : [];
  return {
    ...value,
    schemaVersion: 2,
    supportedMethods,
    profiles,
  };
}

export function isSolutionContractV2(contract: SolutionContract): contract is SolutionContractV2 {
  return contract.schemaVersion === 2;
}

export function validateMethodSelection(
  contractValue: unknown,
  selectedMethodsValue: readonly unknown[],
  methodReasonValue?: unknown,
): ValidatedMethodSelection | null {
  const contract = parseSolutionContract(contractValue);
  if (!isSolutionContractV2(contract)) return null;
  if (!Array.isArray(selectedMethodsValue) || !selectedMethodsValue.every(isMethodKey)) {
    throw new SolutionContractValidationError('请选择有效的估价方法');
  }
  const selectedMethods = normalizeMethods(selectedMethodsValue);
  if (selectedMethods.length !== selectedMethodsValue.length || selectedMethods.length < 1 || selectedMethods.length > 2) {
    throw new SolutionContractValidationError('估价方法必须选择 1 种或 2 种');
  }
  if (selectedMethods.some((method) => !contract.supportedMethods.includes(method))) {
    throw new SolutionContractValidationError('选择的估价方法不在当前方案支持范围内');
  }
  const methodProfileId = createMethodProfileId(selectedMethods);
  const profile = contract.profiles.find((item) => item.id === methodProfileId);
  if (!profile) throw new SolutionContractValidationError('当前方案未生成所选方法组合');
  const reason = typeof methodReasonValue === 'string' ? methodReasonValue.trim() : '';
  return {
    methodProfileId,
    selectedMethods,
    methodReason: selectedMethods.length === 1 && reason ? reason : null,
    profile,
  };
}

export function getCompiledProfileDescriptor(
  contractValue: unknown,
  selectedMethods: readonly MethodKey[],
): CompiledProfileDescriptor | null {
  const contract = parseSolutionContract(contractValue);
  if (!isSolutionContractV2(contract)) return null;
  const profileId = createMethodProfileId(selectedMethods);
  return contract.profiles.find((profile) => profile.id === profileId)?.compiled ?? null;
}
