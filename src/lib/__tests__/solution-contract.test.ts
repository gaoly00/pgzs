import { describe, expect, it } from 'vitest';

import {
  createMethodProfileId,
  generateMethodProfiles,
  getCompiledProfileDescriptor,
  parseSolutionContract,
  validateMethodSelection,
} from '@/lib/solution-contract';

const descriptor = (fileName: string) => ({
  fileName,
  storagePath: `data/${fileName}`,
  sha256: 'a'.repeat(64),
  size: 10,
});

describe('solution contract', () => {
  it('keeps legacy and invalid contracts on V1 behavior', () => {
    expect(parseSolutionContract({}).schemaVersion).toBe(1);
    expect(parseSolutionContract({ schemaVersion: 2, supportedMethods: [] }).schemaVersion).toBe(1);
    expect(validateMethodSelection({}, [], '')).toBeNull();
  });

  it('generates every single and pair profile for the supported subset', () => {
    const profiles = generateMethodProfiles(['cost-approach', 'income-approach']);
    expect(profiles.map((profile) => profile.id)).toEqual([
      'cost-approach',
      'income-approach',
      'cost-approach+income-approach',
    ]);
    expect(createMethodProfileId(['income-approach', 'sales-comp'])).toBe('sales-comp+income-approach');
  });

  it('accepts single and pair method selections without requiring a reason', () => {
    const contract = {
      schemaVersion: 2,
      supportedMethods: ['cost-approach', 'income-approach'],
      profiles: generateMethodProfiles(['cost-approach', 'income-approach']),
    };
    expect(validateMethodSelection(contract, ['cost-approach'], '')).toMatchObject({
      methodProfileId: 'cost-approach',
      selectedMethods: ['cost-approach'],
      methodReason: null,
    });
    expect(validateMethodSelection(contract, ['income-approach', 'cost-approach'])).toMatchObject({
      methodProfileId: 'cost-approach+income-approach',
      selectedMethods: ['cost-approach', 'income-approach'],
      methodReason: null,
    });
  });

  it('rejects unsupported, duplicate, or three-method selections', () => {
    const contract = {
      schemaVersion: 2,
      supportedMethods: ['cost-approach', 'income-approach'],
      profiles: generateMethodProfiles(['cost-approach', 'income-approach']),
    };
    expect(() => validateMethodSelection(contract, ['sales-comp', 'income-approach'])).toThrow();
    expect(() => validateMethodSelection(contract, ['cost-approach', 'cost-approach'])).toThrow();
    expect(() => validateMethodSelection(contract, ['sales-comp', 'cost-approach', 'income-approach'])).toThrow();
  });

  it('returns the compiled assets for the selected profile', () => {
    const profiles = generateMethodProfiles(['cost-approach', 'income-approach']);
    profiles[2].compiled = {
      excel: descriptor('calculation.xlsx'),
      word: descriptor('report.docx'),
    };
    const contract = { schemaVersion: 2, supportedMethods: ['cost-approach', 'income-approach'], profiles };
    expect(getCompiledProfileDescriptor(contract, ['income-approach', 'cost-approach'])).toEqual(profiles[2].compiled);
  });
});
