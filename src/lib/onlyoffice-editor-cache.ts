'use client';

import type { OnlyOfficeEditorInstance } from '@/lib/onlyoffice-client';

interface CachedEditorEntry {
  cacheKey: string;
  signature: string;
  editor: OnlyOfficeEditorInstance;
  container: HTMLDivElement;
  parked: boolean;
  lastUsedAt: number;
}

interface MountedCachedEditor {
  editor: OnlyOfficeEditorInstance;
  signature: string;
}

type DocumentStateListener = (dirty: boolean) => void;

const MAX_CACHED_EDITORS = 4;
const entries = new Map<string, CachedEditorEntry>();
const documentStateListeners = new Map<string, Set<DocumentStateListener>>();
const documentDirtyState = new Map<string, boolean>();
let sequence = 0;

function parkingRoot(): HTMLDivElement {
  let root = document.getElementById('smartval-onlyoffice-editor-parking') as HTMLDivElement | null;
  if (root) return root;
  root = document.createElement('div');
  root.id = 'smartval-onlyoffice-editor-parking';
  root.setAttribute('aria-hidden', 'true');
  Object.assign(root.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: '2px',
    height: '2px',
    overflow: 'hidden',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.appendChild(root);
  return root;
}

function notifyDocumentState(cacheKey: string, dirty: boolean): void {
  documentDirtyState.set(cacheKey, dirty);
  for (const listener of documentStateListeners.get(cacheKey) ?? []) listener(dirty);
}

function destroyEntry(entry: CachedEditorEntry): void {
  entry.editor.destroyEditor?.();
  entry.container.remove();
  entries.delete(entry.cacheKey);
  notifyDocumentState(entry.cacheKey, false);
}

function pruneParkedEditors(): void {
  if (entries.size <= MAX_CACHED_EDITORS) return;
  const parked = [...entries.values()]
    .filter((entry) => entry.parked)
    .sort((left, right) => left.lastUsedAt - right.lastUsedAt);
  while (entries.size > MAX_CACHED_EDITORS && parked.length > 0) {
    destroyEntry(parked.shift()!);
  }
}

function documentConfig(config: Record<string, unknown>): Record<string, unknown> {
  return (config.document && typeof config.document === 'object')
    ? config.document as Record<string, unknown>
    : {};
}

function editorConfig(config: Record<string, unknown>): Record<string, unknown> {
  return (config.editorConfig && typeof config.editorConfig === 'object')
    ? config.editorConfig as Record<string, unknown>
    : {};
}

export function getOnlyOfficeConfigSignature(config: Record<string, unknown>): string {
  const document = documentConfig(config);
  const editor = editorConfig(config);
  return JSON.stringify({
    key: document.key ?? '',
    mode: editor.mode ?? '',
    permissions: document.permissions ?? {},
  });
}

export function mountCachedOnlyOfficeEditor(
  cacheKey: string,
  host: HTMLDivElement,
): MountedCachedEditor | null {
  const entry = entries.get(cacheKey);
  if (!entry) return null;
  host.replaceChildren(entry.container);
  entry.container.className = 'h-full w-full bg-white';
  entry.container.style.width = '';
  entry.container.style.height = '';
  entry.container.style.pointerEvents = 'none';
  entry.parked = false;
  entry.lastUsedAt = Date.now();
  return { editor: entry.editor, signature: entry.signature };
}

export function activateCachedOnlyOfficeEditor(cacheKey: string): void {
  const entry = entries.get(cacheKey);
  if (!entry) return;
  entry.container.style.pointerEvents = '';
  window.setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
}

export function parkCachedOnlyOfficeEditor(cacheKey: string): void {
  const entry = entries.get(cacheKey);
  if (!entry) return;
  entry.container.style.width = '1px';
  entry.container.style.height = '1px';
  entry.container.style.pointerEvents = 'none';
  parkingRoot().appendChild(entry.container);
  entry.parked = true;
  entry.lastUsedAt = Date.now();
  pruneParkedEditors();
}

export function createCachedOnlyOfficeEditor(input: {
  cacheKey: string;
  host: HTMLDivElement;
  config: Record<string, unknown>;
}): OnlyOfficeEditorInstance {
  destroyCachedOnlyOfficeEditor(input.cacheKey);
  const placeholderId = `onlyoffice-cached-${++sequence}`;
  const container = document.createElement('div');
  container.id = placeholderId;
  container.className = 'h-full w-full bg-white';
  input.host.replaceChildren(container);

  const existingEvents = (input.config.events && typeof input.config.events === 'object')
    ? input.config.events as Record<string, unknown>
    : {};
  const existingStateHandler = typeof existingEvents.onDocumentStateChange === 'function'
    ? existingEvents.onDocumentStateChange as (event: { data?: boolean }) => void
    : null;
  const config = {
    ...input.config,
    events: {
      ...existingEvents,
      onDocumentStateChange: (event: { data?: boolean }) => {
        notifyDocumentState(input.cacheKey, Boolean(event.data));
        existingStateHandler?.(event);
      },
    },
  };
  const editor = new window.DocsAPI!.DocEditor(placeholderId, config);
  entries.set(input.cacheKey, {
    cacheKey: input.cacheKey,
    signature: getOnlyOfficeConfigSignature(input.config),
    editor,
    container,
    parked: false,
    lastUsedAt: Date.now(),
  });
  notifyDocumentState(input.cacheKey, false);
  pruneParkedEditors();
  return editor;
}

export function destroyCachedOnlyOfficeEditor(cacheKey: string): void {
  const entry = entries.get(cacheKey);
  if (entry) destroyEntry(entry);
}

export function subscribeOnlyOfficeDocumentState(
  cacheKey: string,
  listener: DocumentStateListener,
): () => void {
  const listeners = documentStateListeners.get(cacheKey) ?? new Set<DocumentStateListener>();
  listeners.add(listener);
  documentStateListeners.set(cacheKey, listeners);
  listener(documentDirtyState.get(cacheKey) ?? false);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) documentStateListeners.delete(cacheKey);
  };
}

export function resetOnlyOfficeEditorCacheForTests(): void {
  for (const entry of [...entries.values()]) destroyEntry(entry);
  documentStateListeners.clear();
  documentDirtyState.clear();
  document.getElementById('smartval-onlyoffice-editor-parking')?.remove();
  sequence = 0;
}
