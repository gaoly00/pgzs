import { describe, expect, it } from 'vitest';

import {
  parseProjectCreateInput,
  ProjectCreateInputError,
} from '@/lib/project-create-input';

const validInput = {
  name: '紫雀路33号院房地产抵押价值评估',
  projectNumber: '京城捷信2026030',
  projectType: 'market-value',
  valuationDate: '2026-03-18',
  propertyType: '住宅',
  address: '北京市海淀区紫雀路33号院',
  valuationMethods: [],
  basicInfo: {
    valuationPurpose: '为确定抵押贷款额度提供价值参考',
    clientInfo: {
      clientName: '北京市海淀区人民法院',
      clientContact: '张三',
      clientPhone: '010-12345678',
    },
    notes: '测试项目',
  },
};

describe('project create input', () => {
  it('normalizes and preserves complete project-level information', () => {
    const result = parseProjectCreateInput(validInput);
    expect(result).toMatchObject({
      name: validInput.name,
      projectNumber: validInput.projectNumber,
      projectType: 'market-value',
      valuationDate: '2026-03-18',
      propertyType: '住宅',
      address: '北京市海淀区紫雀路33号院',
      basicInfo: {
        valuationPurpose: '为确定抵押贷款额度提供价值参考',
        clientInfo: {
          clientName: '北京市海淀区人民法院',
          clientContact: '张三',
          clientPhone: '010-12345678',
        },
      },
    });
  });

  it('fills removed creation fields with empty values when omitted', () => {
    const result = parseProjectCreateInput({
      name: '测试项目',
      projectNumber: 'TEST-001',
      projectType: 'market-value',
      basicInfo: {
        clientInfo: {
          clientName: '测试委托人',
        },
      },
    });

    expect(result).toMatchObject({
      valuationDate: '',
      propertyType: '',
      address: '',
      basicInfo: {
        valuationPurpose: '',
        clientInfo: {
          clientName: '测试委托人',
          clientContact: '',
          clientPhone: '',
          clientAddress: '',
        },
        notes: '',
      },
    });
  });

  it.each([
    ['项目名称', { name: '' }],
    ['项目编号', { projectNumber: '' }],
    ['委托人名称', { basicInfo: { ...validInput.basicInfo, clientInfo: { clientName: '' } } }],
  ])('rejects missing required field: %s', (label, patch) => {
    expect(() => parseProjectCreateInput({ ...validInput, ...patch }))
      .toThrowError(new ProjectCreateInputError(`${label}不能为空`));
  });

  it('rejects an unsupported business type', () => {
    expect(() => parseProjectCreateInput({ ...validInput, projectType: 'unknown' }))
      .toThrow('请选择有效的业务类型');
  });
});
