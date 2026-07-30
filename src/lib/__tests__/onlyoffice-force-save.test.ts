import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  completeOnlyOfficeForceSave,
  forceSaveOnlyOfficeDocument,
} from '@/lib/onlyoffice-force-save';

const originalInternalUrl = process.env.ONLYOFFICE_INTERNAL_URL;

afterEach(() => {
  if (originalInternalUrl === undefined) delete process.env.ONLYOFFICE_INTERNAL_URL;
  else process.env.ONLYOFFICE_INTERNAL_URL = originalInternalUrl;
});

describe('ONLYOFFICE force save', () => {
  it('waits for the callback before completing', async () => {
    process.env.ONLYOFFICE_INTERNAL_URL = 'http://onlyoffice.internal:8080';
    let userdata = '';
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      userdata = JSON.parse(String(init?.body)).userdata;
      return new Response(JSON.stringify({ error: 0, key: 'document-key' }), { status: 200 });
    });

    let completed = false;
    const saving = forceSaveOnlyOfficeDocument({ key: 'document-key', fetchImpl }).then((result) => {
      completed = true;
      return result;
    });
    await vi.waitFor(() => expect(userdata).not.toBe(''));
    expect(completed).toBe(false);

    completeOnlyOfficeForceSave(userdata);

    await expect(saving).resolves.toBe('saved');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://onlyoffice.internal:8080/command?shardkey=document-key',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it.each([1, 4])('continues when the command reports no active changes (error %s)', async (error) => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error, key: 'document-key' }), { status: 200 }),
    );

    await expect(forceSaveOnlyOfficeDocument({ key: 'document-key', fetchImpl }))
      .resolves.toBe('unchanged');
  });

  it('fails instead of extracting after a save timeout', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 0, key: 'document-key' }), { status: 200 }),
    );

    await expect(forceSaveOnlyOfficeDocument({ key: 'document-key', fetchImpl, timeoutMs: 5 }))
      .rejects.toThrow('保存超时');
  });
});
