import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import { assertSafeOfficeArchive } from '@/lib/office-archive-validation';

const LOCAL_FILE_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const CENTRAL_FILE_SIGNATURE = Buffer.from([0x50, 0x4b, 0x01, 0x02]);

function normalDocx(): Buffer {
  return new PizZip()
    .file('[Content_Types].xml', '<Types />')
    .file('word/document.xml', '<w:document><w:p>normal</w:p></w:document>')
    .generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('Office archive resource validation', () => {
  it('accepts a normal deflated Office package', () => {
    expect(() => assertSafeOfficeArchive(normalDocx())).not.toThrow();
  });

  it('uses bounded real decompression when local and central declarations are forged smaller', () => {
    const bytes = new PizZip()
      .file('word/document.xml', 'A'.repeat(512))
      .generate({ type: 'nodebuffer', compression: 'DEFLATE' });
    const localOffset = bytes.indexOf(LOCAL_FILE_SIGNATURE);
    const centralOffset = bytes.indexOf(CENTRAL_FILE_SIGNATURE);
    expect(localOffset).toBeGreaterThanOrEqual(0);
    expect(centralOffset).toBeGreaterThanOrEqual(0);
    bytes.writeUInt32LE(1, localOffset + 22);
    bytes.writeUInt32LE(1, centralOffset + 24);

    expect(() => assertSafeOfficeArchive(bytes, {
      maxXmlEntryBytes: 128,
      maxUncompressedBytes: 1024,
    })).toThrow('解压后大小超过上限');
  });
});
