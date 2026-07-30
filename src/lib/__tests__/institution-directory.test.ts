import { describe, expect, it } from 'vitest';

import institutions from '@/data/cirea-institutions-2025.json';
import { normalizeInstitutionName, validateInstitutionName } from '@/lib/institution-name';

describe('CIREA institution directory', () => {
  it('contains the confirmed institution and a complete local directory', () => {
    expect(institutions.length).toBeGreaterThan(1000);
    expect(institutions).toContain('北京京城捷信房地产评估有限公司');
  });

  it('normalizes harmless full-width and whitespace differences', () => {
    expect(normalizeInstitutionName(' 北京京城捷信（房地产）评估有限公司 '))
      .toBe(normalizeInstitutionName('北京京城捷信(房地产)评估有限公司'));
    expect(validateInstitutionName('北京京城捷信房地产评估有限公司')).toMatchObject({ valid: true });
  });
});
