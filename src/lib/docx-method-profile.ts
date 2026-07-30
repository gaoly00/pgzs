import PizZip from 'pizzip';
import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement,
} from '@xmldom/xmldom';

import {
  createMethodProfileId,
  METHOD_KEYS,
  METHOD_LABELS,
  type MethodKey,
} from '@/lib/solution-contract';

const METHOD_SUFFIX: Record<MethodKey, string> = {
  'sales-comp': 'SALES_COMP',
  'cost-approach': 'COST_APPROACH',
  'income-approach': 'INCOME_APPROACH',
};

const SUFFIX_METHOD = new Map(Object.entries(METHOD_SUFFIX).map(([method, suffix]) => [suffix, method as MethodKey]));
const BLOCK_MARKER = /^\[\[(#|\/)SV_(METHOD|NOT_METHOD)_([A-Z0-9_]+)\]\]$/;
const PROFILE_MARKER = /^\[\[(#|\/)SV_PROFILE_([A-Z0-9_]+(?:__[A-Z0-9_]+)?)\]\]$/;
const METHOD_TOKEN = /\[\[(?:(?:#|\/)SV_(?:METHOD|NOT_METHOD)_[A-Z0-9_]+|(?:#|\/)SV_PROFILE_[A-Z0-9_]+(?:__[A-Z0-9_]+)?|SV_METHOD_[A-Z0-9_]+_ORDER_CN|SV_SELECTED_METHODS_CN|SV_SELECTED_METHOD_COUNT_CN)\]\]/g;
const METHOD_VALUE_TOKEN = /\[\[(?:SV_METHOD_[A-Z0-9_]+_ORDER_CN|SV_SELECTED_METHODS_CN|SV_SELECTED_METHOD_COUNT_CN)\]\]/g;
const ORDER_NUMERALS = ['\u4e00', '\u4e8c'];
export const METHOD_REGION_TAG_PREFIX = 'smartval-method:';

type BlockKind = 'selected' | 'not-selected' | 'profile';

interface MethodBlock {
  target: MethodKey | string;
  kind: BlockKind;
  startIndex: number;
  endIndex: number;
}

interface ParsedTemplate {
  zip: PizZip;
  document: XmlDocument;
  body: XmlElement;
  blocks: MethodBlock[];
  supportedMethods: MethodKey[];
}

export interface DocxMethodTemplateInspection {
  supportedMethods: MethodKey[];
  selectedBlockCount: number;
  notSelectedBlockCount: number;
  profileBlockCount: number;
  methodValueTokenCount: number;
}

export interface DocxMethodCompilationResult {
  bytes: Buffer;
  supportedMethods: MethodKey[];
  selectedMethods: MethodKey[];
  retainedBlockCount: number;
  removedBlockCount: number;
  updateFieldsOnOpen: boolean;
}

function textOf(element: XmlElement): string {
  const texts = element.getElementsByTagName('w:t');
  let value = '';
  for (let index = 0; index < texts.length; index += 1) {
    value += texts.item(index)?.textContent ?? '';
  }
  return value;
}

function directBodyChildren(body: XmlElement): XmlElement[] {
  const result: XmlElement[] = [];
  for (let node = body.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) result.push(node as XmlElement);
  }
  return result;
}

function parseProfileSuffix(suffix: string): string {
  const parts = suffix.split('__');
  const methods = parts.map((part) => SUFFIX_METHOD.get(part));
  if (methods.some((method) => !method)) {
    throw new Error(`Word profile marker uses an unknown method combination: ${suffix}`);
  }
  const profileId = createMethodProfileId(methods as MethodKey[]);
  const canonicalSuffix = (methods as MethodKey[]).map((method) => METHOD_SUFFIX[method]).join('__');
  if (parts.length < 1 || parts.length > 2 || new Set(parts).size !== parts.length || suffix !== canonicalSuffix) {
    throw new Error(`Word profile marker uses a non-canonical method combination: ${suffix}`);
  }
  return profileId;
}

function parseMarker(text: string): { opening: boolean; kind: BlockKind; target: MethodKey | string } | null {
  const methodMatch = text.match(BLOCK_MARKER);
  if (methodMatch) {
    const method = SUFFIX_METHOD.get(methodMatch[3]);
    if (!method) throw new Error(`Word method marker uses an unknown method: ${methodMatch[3]}`);
    return {
      opening: methodMatch[1] === '#',
      kind: methodMatch[2] === 'METHOD' ? 'selected' : 'not-selected',
      target: method,
    };
  }
  const profileMatch = text.match(PROFILE_MARKER);
  if (!profileMatch) return null;
  return {
    opening: profileMatch[1] === '#',
    kind: 'profile',
    target: parseProfileSuffix(profileMatch[2]),
  };
}

function parseTemplate(templateBytes: Buffer): ParsedTemplate {
  const zip = new PizZip(templateBytes);
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('Word template is missing word/document.xml');
  const document = new DOMParser().parseFromString(file.asText(), 'application/xml');
  const body = document.getElementsByTagName('w:body').item(0) as XmlElement | null;
  if (!body) throw new Error('Word template is missing the document body');

  const children = directBodyChildren(body);
  const blocks: MethodBlock[] = [];
  let open: Omit<MethodBlock, 'endIndex'> | null = null;

  children.forEach((child, index) => {
    const text = textOf(child).trim();
    const containsMarker = text.includes('[[#SV_') || text.includes('[[/SV_');
    const marker = parseMarker(text);
    if (containsMarker && (!marker || child.tagName !== 'w:p')) {
      throw new Error('Word method markers must be the only text in a top-level paragraph');
    }
    if (!marker) return;
    if (marker.opening) {
      if (open) throw new Error('Word method blocks cannot be nested');
      open = { target: marker.target, kind: marker.kind, startIndex: index };
      return;
    }
    if (!open) throw new Error(`Word method block has a closing marker without an opening marker: ${text}`);
    if (open.target !== marker.target || open.kind !== marker.kind) {
      throw new Error(`Word method block marker does not match its opening marker: ${text}`);
    }
    const block: MethodBlock = { ...open, endIndex: index };
    for (let blockIndex = block.startIndex + 1; blockIndex < block.endIndex; blockIndex += 1) {
      if (children[blockIndex].getElementsByTagName('w:sectPr').length > 0) {
        throw new Error(`Word conditional block ${block.target} contains a section break`);
      }
    }
    blocks.push(block);
    open = null;
  });

  const unclosed = open as Omit<MethodBlock, 'endIndex'> | null;
  if (unclosed) {
    throw new Error(`Word conditional block is missing its closing marker: ${unclosed.target}`);
  }

  const supported = new Set(blocks
    .filter((block) => block.kind === 'selected')
    .map((block) => block.target as MethodKey));
  for (const block of blocks.filter((item) => item.kind === 'profile')) {
    const unsupported = String(block.target).split('+').find((method) => !supported.has(method as MethodKey));
    if (unsupported) {
      throw new Error(`Word profile block references a method without a selected-method block: ${unsupported}`);
    }
  }
  return {
    zip,
    document,
    body,
    blocks,
    supportedMethods: METHOD_KEYS.filter((method) => supported.has(method)),
  };
}

function validateSelection(selectedMethods: MethodKey[], supportedMethods: MethodKey[]): void {
  if (selectedMethods.length < 1 || selectedMethods.length > 2) {
    throw new Error('A method profile must select one or two valuation methods');
  }
  if (new Set(selectedMethods).size !== selectedMethods.length) {
    throw new Error('A method profile cannot contain duplicate valuation methods');
  }
  const known = new Set<MethodKey>(METHOD_KEYS);
  const supported = new Set(supportedMethods);
  for (const method of selectedMethods) {
    if (!known.has(method)) throw new Error(`Unknown valuation method: ${method}`);
    if (!supported.has(method)) throw new Error(`Word template does not support method: ${method}`);
  }
}

function bookmarkIds(elements: XmlElement[], tagName: 'w:bookmarkStart' | 'w:bookmarkEnd'): Set<string> {
  const ids = new Set<string>();
  for (const element of elements) {
    const bookmarks = element.getElementsByTagName(tagName);
    for (let index = 0; index < bookmarks.length; index += 1) {
      const id = (bookmarks.item(index) as XmlElement).getAttribute('w:id');
      if (id) ids.add(id);
    }
  }
  return ids;
}

function removedBookmarkNames(elements: XmlElement[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const element of elements) {
    const bookmarks = element.getElementsByTagName('w:bookmarkStart');
    for (let index = 0; index < bookmarks.length; index += 1) {
      const bookmark = bookmarks.item(index) as XmlElement;
      const id = bookmark.getAttribute('w:id');
      const name = bookmark.getAttribute('w:name');
      if (id && name && !name.startsWith('_')) result.set(id, name);
    }
  }
  return result;
}

function bookmarkNames(elements: XmlElement[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const element of elements) {
    const bookmarks = element.getElementsByTagName('w:bookmarkStart');
    for (let index = 0; index < bookmarks.length; index += 1) {
      const bookmark = bookmarks.item(index) as XmlElement;
      const id = bookmark.getAttribute('w:id');
      const name = bookmark.getAttribute('w:name');
      if (id && name) result.set(id, name);
    }
  }
  return result;
}

function remainingReferencesBookmark(remainingText: string, bookmarkName: string): boolean {
  const escaped = bookmarkName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:REF|PAGEREF)\\s+${escaped}(?:\\s|\\\\|$)`, 'i').test(remainingText);
}

function removeBookmarkFragments(elements: XmlElement[], ids: Set<string>): void {
  for (const element of elements) {
    for (const tagName of ['w:bookmarkStart', 'w:bookmarkEnd'] as const) {
      const bookmarks = Array.from({ length: element.getElementsByTagName(tagName).length }, (_, index) => (
        element.getElementsByTagName(tagName).item(index) as XmlElement
      ));
      for (const bookmark of bookmarks) {
        const id = bookmark.getAttribute('w:id');
        if (id && ids.has(id) && bookmark.parentNode) bookmark.parentNode.removeChild(bookmark);
      }
    }
  }
}

function sanitizeBookmarkSafety(remaining: XmlElement[], removed: XmlElement[]): void {
  if (removed.length === 0) return;
  const removedStarts = bookmarkIds(removed, 'w:bookmarkStart');
  const removedEnds = bookmarkIds(removed, 'w:bookmarkEnd');
  const remainingText = remaining.map((element) => new XMLSerializer().serializeToString(element)).join('');
  const allNames = new Map([...bookmarkNames(remaining), ...bookmarkNames(removed)]);
  const splitIds = new Set<string>();
  for (const id of new Set([...removedStarts, ...removedEnds])) {
    if (removedStarts.has(id) !== removedEnds.has(id)) {
      const name = allNames.get(id);
      if (name && remainingReferencesBookmark(remainingText, name)) {
        throw new Error(`Removing a Word method block would break a REF/PAGEREF field: ${name}`);
      }
      splitIds.add(id);
    }
  }
  removeBookmarkFragments(remaining, splitIds);

  const names = removedBookmarkNames(removed);
  if (names.size === 0) return;
  for (const name of names.values()) {
    if (remainingReferencesBookmark(remainingText, name)) {
      throw new Error(`Removing a Word method block would break a REF/PAGEREF field: ${name}`);
    }
  }
}

function replaceAcrossTextNodes(paragraph: XmlElement, token: string, replacement: string): number {
  const collection = paragraph.getElementsByTagName('w:t');
  const nodes: XmlElement[] = [];
  const values: string[] = [];
  const starts: number[] = [];
  let fullText = '';
  for (let index = 0; index < collection.length; index += 1) {
    const node = collection.item(index) as XmlElement;
    nodes.push(node);
    values.push(node.textContent ?? '');
    starts.push(fullText.length);
    fullText += node.textContent ?? '';
  }

  const occurrences: number[] = [];
  for (let start = fullText.indexOf(token); start >= 0; start = fullText.indexOf(token, start + token.length)) {
    occurrences.push(start);
  }
  for (let matchIndex = occurrences.length - 1; matchIndex >= 0; matchIndex -= 1) {
    const start = occurrences[matchIndex];
    const end = start + token.length;
    const startNode = starts.findLastIndex((offset) => offset <= start);
    const endNode = starts.findLastIndex((offset) => offset < end);
    const localStart = start - starts[startNode];
    const localEnd = end - starts[endNode];
    if (startNode === endNode) {
      values[startNode] = `${values[startNode].slice(0, localStart)}${replacement}${values[startNode].slice(localEnd)}`;
      nodes[startNode].textContent = values[startNode];
      continue;
    }
    values[startNode] = `${values[startNode].slice(0, localStart)}${replacement}`;
    nodes[startNode].textContent = values[startNode];
    for (let nodeIndex = startNode + 1; nodeIndex < endNode; nodeIndex += 1) {
      values[nodeIndex] = '';
      nodes[nodeIndex].textContent = '';
    }
    values[endNode] = values[endNode].slice(localEnd);
    nodes[endNode].textContent = values[endNode];
  }
  return occurrences.length;
}

function replaceOrderTokens(document: XmlDocument, selectedMethods: MethodKey[]): void {
  const paragraphs = document.getElementsByTagName('w:p');
  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs.item(index) as XmlElement;
    selectedMethods.forEach((method, order) => {
      replaceAcrossTextNodes(paragraph, `[[SV_METHOD_${METHOD_SUFFIX[method]}_ORDER_CN]]`, ORDER_NUMERALS[order]);
    });
    replaceAcrossTextNodes(
      paragraph,
      '[[SV_SELECTED_METHODS_CN]]',
      selectedMethods.map((method) => METHOD_LABELS[method]).join('、'),
    );
    replaceAcrossTextNodes(
      paragraph,
      '[[SV_SELECTED_METHOD_COUNT_CN]]',
      ORDER_NUMERALS[selectedMethods.length - 1],
    );
  }
}

function assertNoMethodTokens(document: XmlDocument): void {
  if (!document.documentElement) throw new Error('Compiled Word document is missing its root element');
  const text = textOf(document.documentElement);
  const residue = text.match(METHOD_TOKEN);
  if (residue) throw new Error(`Compiled Word document contains an unresolved method token: ${residue[0]}`);
}

function requestFieldUpdates(zip: PizZip): boolean {
  const file = zip.file('word/settings.xml');
  if (!file) return false;
  let xml = file.asText();
  if (/<w:updateFields\b/.test(xml)) {
    xml = xml.replace(/<w:updateFields\b[^>]*\/?\s*>/, '<w:updateFields w:val="true"/>');
  } else if (/<\/w:settings>/.test(xml)) {
    xml = xml.replace('</w:settings>', '<w:updateFields w:val="true"/></w:settings>');
  } else {
    return false;
  }
  zip.file('word/settings.xml', xml);
  return true;
}

function markFieldsDirty(document: XmlDocument): void {
  const fields = document.getElementsByTagName('w:fldChar');
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields.item(index) as XmlElement;
    if (field.getAttribute('w:fldCharType') === 'begin') field.setAttribute('w:dirty', 'true');
  }
  const simpleFields = document.getElementsByTagName('w:fldSimple');
  for (let index = 0; index < simpleFields.length; index += 1) {
    (simpleFields.item(index) as XmlElement).setAttribute('w:dirty', 'true');
  }
}

function createMethodRegion(
  document: XmlDocument,
  key: string,
  active: boolean,
): { control: XmlElement; content: XmlElement } {
  const control = document.createElement('w:sdt');
  const properties = document.createElement('w:sdtPr');
  const alias = document.createElement('w:alias');
  alias.setAttribute('w:val', `SmartVal method region ${key}`);
  const tag = document.createElement('w:tag');
  tag.setAttribute('w:val', `${METHOD_REGION_TAG_PREFIX}${key}:${active ? '1' : '0'}`);
  const content = document.createElement('w:sdtContent');
  properties.appendChild(alias);
  properties.appendChild(tag);
  control.appendChild(properties);
  control.appendChild(content);
  return { control, content };
}

export function inspectDocxMethodTemplate(templateBytes: Buffer): DocxMethodTemplateInspection {
  const parsed = parseTemplate(templateBytes);
  if (!parsed.document.documentElement) throw new Error('Word template is missing its root element');
  const text = textOf(parsed.document.documentElement);
  return {
    supportedMethods: parsed.supportedMethods,
    selectedBlockCount: parsed.blocks.filter((block) => block.kind === 'selected').length,
    notSelectedBlockCount: parsed.blocks.filter((block) => block.kind === 'not-selected').length,
    profileBlockCount: parsed.blocks.filter((block) => block.kind === 'profile').length,
    methodValueTokenCount: (text.match(METHOD_VALUE_TOKEN) ?? []).length,
  };
}

export function compileDocxMethodProfile(input: {
  templateBytes: Buffer;
  selectedMethods: MethodKey[];
}): DocxMethodCompilationResult {
  const parsed = parseTemplate(input.templateBytes);
  validateSelection(input.selectedMethods, parsed.supportedMethods);
  const selected = new Set(input.selectedMethods);
  const selectedProfileId = createMethodProfileId(input.selectedMethods);
  const children = directBodyChildren(parsed.body);
  const removeIndexes = new Set<number>();
  const blockKeys = new Map<MethodBlock, string>();
  const blockActive = new Map<MethodBlock, boolean>();
  const occurrences = new Map<string, number>();
  let retainedBlockCount = 0;
  let removedBlockCount = 0;

  for (const block of parsed.blocks) {
    const baseKey = `${block.kind}:${block.target}`;
    const occurrence = occurrences.get(baseKey) ?? 0;
    occurrences.set(baseKey, occurrence + 1);
    blockKeys.set(block, `${baseKey}:${occurrence}`);
    const keepContent = block.kind === 'profile'
      ? block.target === selectedProfileId
      : block.kind === 'selected'
        ? selected.has(block.target as MethodKey)
        : !selected.has(block.target as MethodKey);
    blockActive.set(block, keepContent);
    removeIndexes.add(block.startIndex);
    removeIndexes.add(block.endIndex);
    if (keepContent) {
      retainedBlockCount += 1;
    } else {
      removedBlockCount += 1;
      for (let index = block.startIndex + 1; index < block.endIndex; index += 1) removeIndexes.add(index);
    }
  }

  const removed = [...removeIndexes].map((index) => children[index]);
  const remaining = children.filter((_, index) => !removeIndexes.has(index));
  sanitizeBookmarkSafety(remaining, removed);

  for (let blockIndex = parsed.blocks.length - 1; blockIndex >= 0; blockIndex -= 1) {
    const block = parsed.blocks[blockIndex];
    const start = children[block.startIndex];
    const end = children[block.endIndex];
    const active = blockActive.get(block) ?? false;
    const region = createMethodRegion(parsed.document, blockKeys.get(block)!, active);
    parsed.body.insertBefore(region.control, start);
    for (let index = block.startIndex + 1; index < block.endIndex; index += 1) {
      const child = children[index];
      if (child.parentNode !== parsed.body) continue;
      parsed.body.removeChild(child);
      if (active) region.content.appendChild(child);
    }
    if (start.parentNode === parsed.body) parsed.body.removeChild(start);
    if (end.parentNode === parsed.body) parsed.body.removeChild(end);
  }
  replaceOrderTokens(parsed.document, input.selectedMethods);
  assertNoMethodTokens(parsed.document);
  markFieldsDirty(parsed.document);
  parsed.zip.file('word/document.xml', new XMLSerializer().serializeToString(parsed.document));
  const updateFieldsOnOpen = requestFieldUpdates(parsed.zip);

  return {
    bytes: parsed.zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }),
    supportedMethods: parsed.supportedMethods,
    selectedMethods: [...input.selectedMethods],
    retainedBlockCount,
    removedBlockCount,
    updateFieldsOnOpen,
  };
}
