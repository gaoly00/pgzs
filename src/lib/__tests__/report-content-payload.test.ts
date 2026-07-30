import { describe, expect, it } from 'vitest';

import { buildContentPayload } from '@/lib/report-content-payload';

describe('report content payload', () => {
  it('adds the project single-method reason when requested', () => {
    expect(buildContentPayload([], { methodReason: 'Comparable evidence is insufficient' })).toEqual({
      SV_METHOD_REASON: 'Comparable evidence is insufficient',
    });
  });

  it('keeps the reserved reason key out of legacy payloads', () => {
    expect(buildContentPayload([{ contentKey: 'CONTENT_POLICY', body: 'Policy text' }])).toEqual({
      CONTENT_POLICY: 'Policy text',
    });
  });

  it('rejects a content version that collides with the reserved reason key', () => {
    expect(() => buildContentPayload([
      { contentKey: 'SV_METHOD_REASON', body: 'Wrong source' },
    ], { methodReason: 'Project reason' })).toThrow(/reserved/);
  });
});
