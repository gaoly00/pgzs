import {
  createMethodProfileId,
  generateMethodProfiles,
  METHOD_LABELS,
  type MethodKey,
  type MethodProfile,
} from '@/lib/solution-contract';
import { compileDocxMethodProfile, inspectDocxMethodTemplate } from '@/lib/docx-method-profile';
import { compileXlsxMethodProfile, parseXlsxMethodContract } from '@/lib/xlsx-method-profile';
import type { SolutionFileDescriptor } from '@/types/institution-workflow';

export interface MethodTemplateInspection {
  ok: boolean;
  excelMethods: MethodKey[];
  wordMethods: MethodKey[];
  profiles: MethodProfile[];
  issues: string[];
  warnings: string[];
  wordProfileBlockCount: number;
  wordMethodValueTokenCount: number;
}

export type MethodPreviewKind = 'excel' | 'word';

export interface MethodPreviewFile {
  bytes: Buffer;
  fileName: string;
  contentType: string;
}

function sameMethods(left: MethodKey[], right: MethodKey[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function inspectExcel(bytes: Buffer): { methods: MethodKey[]; issue?: string } {
  try {
    return { methods: parseXlsxMethodContract(bytes).supportedMethods };
  } catch (error) {
    return {
      methods: [],
      issue: error instanceof Error ? `Excel：${error.message}` : 'Excel：方法配置读取失败',
    };
  }
}

function inspectWord(bytes: Buffer): { methods: MethodKey[]; profileBlockCount: number; methodValueTokenCount: number; issue?: string } {
  try {
    const inspection = inspectDocxMethodTemplate(bytes);
    return {
      methods: inspection.supportedMethods,
      profileBlockCount: inspection.profileBlockCount,
      methodValueTokenCount: inspection.methodValueTokenCount,
    };
  } catch (error) {
    return {
      methods: [],
      profileBlockCount: 0,
      methodValueTokenCount: 0,
      issue: error instanceof Error ? `Word：${error.message}` : 'Word：方法标记读取失败',
    };
  }
}

export function inspectMethodTemplates(input: {
  excelBytes?: Buffer;
  wordBytes?: Buffer;
}): MethodTemplateInspection {
  const issues: string[] = [];
  const warnings: string[] = [];
  const excel = input.excelBytes ? inspectExcel(input.excelBytes) : { methods: [] as MethodKey[], issue: 'Excel：尚未上传测算母版' };
  const word = input.wordBytes
    ? inspectWord(input.wordBytes)
    : { methods: [] as MethodKey[], profileBlockCount: 0, methodValueTokenCount: 0, issue: 'Word：尚未上传报告模板' };
  if (excel.issue) issues.push(excel.issue);
  if (word.issue) issues.push(word.issue);
  if (!excel.issue && !word.issue && !sameMethods(excel.methods, word.methods)) {
    issues.push('Excel 与 Word 声明的估价方法不一致，请保持两边方法相同。');
  }
  if (!word.issue && word.profileBlockCount === 0) {
    warnings.push('Word：没有检测到组合专属段。若结论或说明文字会随方法组合变化，建议增加组合专属段。');
  }
  if (!word.issue && word.methodValueTokenCount === 0) {
    warnings.push('Word：没有检测到方法结论变量。建议在结论段使用已选方法、方法数量和方法顺序变量。');
  }
  const profiles = issues.length === 0 ? generateMethodProfiles(excel.methods) : [];
  return {
    ok: issues.length === 0,
    excelMethods: excel.methods,
    wordMethods: word.methods,
    profiles,
    issues,
    warnings,
    wordProfileBlockCount: word.profileBlockCount,
    wordMethodValueTokenCount: word.methodValueTokenCount,
  };
}

export function methodProfileLabel(methods: readonly MethodKey[]): string {
  return methods.map((method) => METHOD_LABELS[method]).join(' + ');
}

function safeDownloadName(value: string): string {
  return value
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function previewFileName(input: {
  kind: MethodPreviewKind;
  selectedMethods: readonly MethodKey[];
  sourceFileName?: string;
}): string {
  const extension = input.kind === 'excel' ? '.xlsx' : '.docx';
  const source = input.sourceFileName?.replace(/\.[^.]+$/, '');
  const parts = [
    methodProfileLabel(input.selectedMethods).replace(/\s+\+\s+/g, '+'),
    input.kind === 'excel' ? '测算表预览' : '报告预览',
    source,
  ].filter(Boolean);
  return `${safeDownloadName(parts.join('-'))}${extension}`;
}

export function compileMethodPreview(input: {
  kind: MethodPreviewKind;
  selectedMethods: MethodKey[];
  excelBytes: Buffer;
  wordBytes: Buffer;
  excelFile?: SolutionFileDescriptor | null;
  wordFile?: SolutionFileDescriptor | null;
}): MethodPreviewFile {
  const inspection = inspectMethodTemplates({
    excelBytes: input.excelBytes,
    wordBytes: input.wordBytes,
  });
  if (!inspection.ok) throw new Error(inspection.issues.join('；'));
  const profileId = createMethodProfileId(input.selectedMethods);
  const profile = inspection.profiles.find((item) => item.id === profileId);
  if (!profile) throw new Error('请选择当前模板支持的方法组合。');

  if (input.kind === 'excel') {
    const compiled = compileXlsxMethodProfile({
      templateBytes: input.excelBytes,
      selectedMethods: profile.selectedMethods,
    });
    return {
      bytes: compiled.bytes,
      fileName: previewFileName({
        kind: input.kind,
        selectedMethods: profile.selectedMethods,
        sourceFileName: input.excelFile?.fileName,
      }),
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  const compiled = compileDocxMethodProfile({
    templateBytes: input.wordBytes,
    selectedMethods: profile.selectedMethods,
  });
  return {
    bytes: compiled.bytes,
    fileName: previewFileName({
      kind: input.kind,
      selectedMethods: profile.selectedMethods,
      sourceFileName: input.wordFile?.fileName,
    }),
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
}
