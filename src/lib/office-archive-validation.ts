import { inflateRawSync } from 'node:zlib';

export const MAX_OFFICE_ARCHIVE_ENTRIES = 4_096;
export const MAX_OFFICE_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
export const MAX_OFFICE_XML_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 250;
const MIN_RATIO_CHECK_BYTES = 1024 * 1024;
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_FILE_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;
const ZIP64_EXTRA_ID = 0x0001;

interface OfficeArchiveLimits {
  maxEntries: number;
  maxUncompressedBytes: number;
  maxXmlEntryBytes: number;
}

interface ArchiveEntry {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  declaredUncompressedSize: number;
  dataStart: number;
  dataEnd: number;
  localStart: number;
}

export class UnsafeOfficeArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeOfficeArchiveError';
  }
}

function findEndOfCentralDirectory(bytes: Buffer): number {
  const minimumOffset = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= minimumOffset; offset -= 1) {
    if (bytes.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  throw new UnsafeOfficeArchiveError('Office 文件缺少有效的 ZIP 中央目录');
}

function assertNoZip64Extra(extra: Buffer): void {
  let offset = 0;
  while (offset < extra.length) {
    if (offset + 4 > extra.length) throw new UnsafeOfficeArchiveError('Office 文件 ZIP 扩展字段无效');
    const headerId = extra.readUInt16LE(offset);
    const dataSize = extra.readUInt16LE(offset + 2);
    offset += 4;
    if (offset + dataSize > extra.length) throw new UnsafeOfficeArchiveError('Office 文件 ZIP 扩展字段越界');
    if (headerId === ZIP64_EXTRA_ID) throw new UnsafeOfficeArchiveError('Office 文件不能使用 ZIP64');
    offset += dataSize;
  }
}

function assertSupportedFlags(flags: number): void {
  if ((flags & 0x41) !== 0) throw new UnsafeOfficeArchiveError('Office 文件不能包含加密 ZIP 条目');
  if ((flags & 0x08) !== 0) throw new UnsafeOfficeArchiveError('Office 文件不能使用 data descriptor');
}

function readEntry(
  bytes: Buffer,
  centralOffset: number,
  centralDirectoryEnd: number,
  localDataEnd: number,
): {
  entry: ArchiveEntry;
  nextOffset: number;
} {
  if (centralOffset + 46 > centralDirectoryEnd || bytes.readUInt32LE(centralOffset) !== CENTRAL_FILE_SIGNATURE) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 条目无效');
  }
  const flags = bytes.readUInt16LE(centralOffset + 8);
  const compressionMethod = bytes.readUInt16LE(centralOffset + 10);
  const crc32 = bytes.readUInt32LE(centralOffset + 16);
  const compressedSize = bytes.readUInt32LE(centralOffset + 20);
  const declaredUncompressedSize = bytes.readUInt32LE(centralOffset + 24);
  const fileNameLength = bytes.readUInt16LE(centralOffset + 28);
  const extraLength = bytes.readUInt16LE(centralOffset + 30);
  const commentLength = bytes.readUInt16LE(centralOffset + 32);
  const diskStart = bytes.readUInt16LE(centralOffset + 34);
  const localStart = bytes.readUInt32LE(centralOffset + 42);
  const nextOffset = centralOffset + 46 + fileNameLength + extraLength + commentLength;
  if (nextOffset > centralDirectoryEnd) throw new UnsafeOfficeArchiveError('Office 文件 ZIP 条目越界');
  assertSupportedFlags(flags);
  if (compressionMethod !== 0 && compressionMethod !== 8) {
    throw new UnsafeOfficeArchiveError('Office 文件包含不支持的压缩格式');
  }
  if (diskStart !== 0) throw new UnsafeOfficeArchiveError('Office 文件不能使用分卷 ZIP');
  if (compressedSize === 0xffffffff
    || declaredUncompressedSize === 0xffffffff
    || localStart === 0xffffffff) {
    throw new UnsafeOfficeArchiveError('Office 文件不能使用 ZIP64 条目');
  }

  const centralName = bytes.subarray(centralOffset + 46, centralOffset + 46 + fileNameLength);
  const centralExtraStart = centralOffset + 46 + fileNameLength;
  assertNoZip64Extra(bytes.subarray(centralExtraStart, centralExtraStart + extraLength));
  if (localStart + 30 > localDataEnd || bytes.readUInt32LE(localStart) !== LOCAL_FILE_SIGNATURE) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 本地条目无效');
  }
  const localFlags = bytes.readUInt16LE(localStart + 6);
  const localMethod = bytes.readUInt16LE(localStart + 8);
  const localCrc32 = bytes.readUInt32LE(localStart + 14);
  const localCompressedSize = bytes.readUInt32LE(localStart + 18);
  const localUncompressedSize = bytes.readUInt32LE(localStart + 22);
  const localNameLength = bytes.readUInt16LE(localStart + 26);
  const localExtraLength = bytes.readUInt16LE(localStart + 28);
  const dataStart = localStart + 30 + localNameLength + localExtraLength;
  const dataEnd = dataStart + compressedSize;
  if (dataStart > localDataEnd || dataEnd > localDataEnd || dataEnd < dataStart) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 数据越界');
  }
  assertSupportedFlags(localFlags);
  if (localFlags !== flags
    || localMethod !== compressionMethod
    || localCrc32 !== crc32
    || localCompressedSize !== compressedSize
    || localUncompressedSize !== declaredUncompressedSize) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 本地条目与中央目录不一致');
  }
  const localName = bytes.subarray(localStart + 30, localStart + 30 + localNameLength);
  if (!centralName.equals(localName)) throw new UnsafeOfficeArchiveError('Office 文件 ZIP 条目名称不一致');
  const localExtraStart = localStart + 30 + localNameLength;
  assertNoZip64Extra(bytes.subarray(localExtraStart, localExtraStart + localExtraLength));

  return {
    entry: {
      fileName: centralName.toString('utf8'),
      compressionMethod,
      compressedSize,
      declaredUncompressedSize,
      dataStart,
      dataEnd,
      localStart,
    },
    nextOffset,
  };
}

function actualUncompressedSize(bytes: Buffer, entry: ArchiveEntry, maxOutputBytes: number): number {
  if (maxOutputBytes < 0) throw new UnsafeOfficeArchiveError('Office 文件解压后总大小超过上限');
  const compressed = bytes.subarray(entry.dataStart, entry.dataEnd);
  if (entry.compressionMethod === 0) {
    if (compressed.length > maxOutputBytes) {
      throw new UnsafeOfficeArchiveError('Office 文件解压后大小超过上限');
    }
    return compressed.length;
  }
  if (maxOutputBytes === 0) throw new UnsafeOfficeArchiveError('Office 文件解压后大小超过上限');
  try {
    return inflateRawSync(compressed, { maxOutputLength: maxOutputBytes }).length;
  } catch {
    throw new UnsafeOfficeArchiveError('Office 文件压缩数据无效或解压后大小超过上限');
  }
}

export function assertSafeOfficeArchive(
  bytes: Buffer,
  limits: Partial<OfficeArchiveLimits> = {},
): void {
  if (bytes.length < 22) throw new UnsafeOfficeArchiveError('Office 文件不是有效 ZIP 包');
  const maxEntries = limits.maxEntries ?? MAX_OFFICE_ARCHIVE_ENTRIES;
  const maxUncompressedBytes = limits.maxUncompressedBytes ?? MAX_OFFICE_UNCOMPRESSED_BYTES;
  const maxXmlEntryBytes = limits.maxXmlEntryBytes ?? MAX_OFFICE_XML_ENTRY_BYTES;
  const eocd = findEndOfCentralDirectory(bytes);
  const commentLength = bytes.readUInt16LE(eocd + 20);
  if (eocd + 22 + commentLength !== bytes.length) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 结束记录无效');
  }
  const diskNumber = bytes.readUInt16LE(eocd + 4);
  const centralDisk = bytes.readUInt16LE(eocd + 6);
  const entriesOnDisk = bytes.readUInt16LE(eocd + 8);
  const entryCount = bytes.readUInt16LE(eocd + 10);
  const centralSize = bytes.readUInt32LE(eocd + 12);
  const centralStart = bytes.readUInt32LE(eocd + 16);
  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new UnsafeOfficeArchiveError('Office 文件不能使用分卷 ZIP');
  }
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralStart === 0xffffffff) {
    throw new UnsafeOfficeArchiveError('Office 文件不能使用 ZIP64');
  }
  if (entryCount > maxEntries) throw new UnsafeOfficeArchiveError('Office 文件包含过多 ZIP 条目');
  const centralEnd = centralStart + centralSize;
  if (centralEnd !== eocd || centralEnd < centralStart) {
    throw new UnsafeOfficeArchiveError('Office 文件 ZIP 中央目录无效');
  }

  const entries: ArchiveEntry[] = [];
  let centralOffset = centralStart;
  for (let index = 0; index < entryCount; index += 1) {
    const parsed = readEntry(bytes, centralOffset, centralEnd, centralStart);
    entries.push(parsed.entry);
    centralOffset = parsed.nextOffset;
  }
  if (centralOffset !== centralEnd) throw new UnsafeOfficeArchiveError('Office 文件 ZIP 中央目录长度不一致');

  const ranges = entries
    .map((entry) => ({ start: entry.localStart, end: entry.dataEnd }))
    .sort((left, right) => left.start - right.start);
  for (let index = 0; index < ranges.length; index += 1) {
    if (ranges[index].start >= centralStart || ranges[index].end > centralStart) {
      throw new UnsafeOfficeArchiveError('Office 文件 ZIP 本地条目越界');
    }
    if (index > 0 && ranges[index].start < ranges[index - 1].end) {
      throw new UnsafeOfficeArchiveError('Office 文件 ZIP 条目范围重叠');
    }
  }

  let totalActual = 0;
  for (const entry of entries) {
    const isXml = /\.(?:xml|rels)$/i.test(entry.fileName);
    const entryLimit = Math.min(
      maxUncompressedBytes - totalActual,
      isXml ? maxXmlEntryBytes : maxUncompressedBytes,
    );
    const actualSize = actualUncompressedSize(bytes, entry, entryLimit);
    if (actualSize !== entry.declaredUncompressedSize) {
      throw new UnsafeOfficeArchiveError('Office 文件 ZIP 条目实际大小与声明不一致');
    }
    totalActual += actualSize;
    if (totalActual > maxUncompressedBytes) {
      throw new UnsafeOfficeArchiveError('Office 文件解压后总大小超过上限');
    }
    if (isXml && actualSize > maxXmlEntryBytes) {
      throw new UnsafeOfficeArchiveError('Office 文件 XML 条目超过大小上限');
    }
    if (actualSize >= MIN_RATIO_CHECK_BYTES
      && (entry.compressedSize === 0 || actualSize / entry.compressedSize > MAX_COMPRESSION_RATIO)) {
      throw new UnsafeOfficeArchiveError('Office 文件压缩率异常');
    }
  }
}
