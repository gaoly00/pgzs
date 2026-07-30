import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  activateCachedOnlyOfficeEditor,
  createCachedOnlyOfficeEditor,
  destroyCachedOnlyOfficeEditor,
  getOnlyOfficeConfigSignature,
  mountCachedOnlyOfficeEditor,
  parkCachedOnlyOfficeEditor,
  resetOnlyOfficeEditorCacheForTests,
  subscribeOnlyOfficeDocumentState,
} from '@/lib/onlyoffice-editor-cache';

const destroyEditor = vi.fn();
let capturedConfig: Record<string, unknown> | null = null;

beforeEach(() => {
  destroyEditor.mockReset();
  capturedConfig = null;
  window.DocsAPI = {
    DocEditor: class {
      destroyEditor = destroyEditor;

      constructor(_placeholderId: string, config: Record<string, unknown>) {
        capturedConfig = config;
      }
    },
  };
});

afterEach(() => {
  resetOnlyOfficeEditorCacheForTests();
  delete window.DocsAPI;
});

function editorConfig(key = 'document-1'): Record<string, unknown> {
  return {
    document: { key, permissions: { edit: true } },
    editorConfig: { mode: 'edit' },
  };
}

describe('ONLYOFFICE editor cache', () => {
  it('parks and restores the same editor DOM without recreating it', () => {
    const firstHost = document.createElement('div');
    const secondHost = document.createElement('div');
    document.body.append(firstHost, secondHost);

    const editor = createCachedOnlyOfficeEditor({
      cacheKey: 'project:calculation',
      host: firstHost,
      config: editorConfig(),
    });
    const container = firstHost.firstElementChild;
    parkCachedOnlyOfficeEditor('project:calculation');
    const restored = mountCachedOnlyOfficeEditor('project:calculation', secondHost);
    activateCachedOnlyOfficeEditor('project:calculation');

    expect(restored?.editor).toBe(editor);
    expect(secondHost.firstElementChild).toBe(container);
    expect(destroyEditor).not.toHaveBeenCalled();
  });

  it('includes document key, mode, and permissions in the validation signature', () => {
    expect(getOnlyOfficeConfigSignature(editorConfig('one')))
      .not.toBe(getOnlyOfficeConfigSignature(editorConfig('two')));
    expect(getOnlyOfficeConfigSignature(editorConfig('one')))
      .toBe(getOnlyOfficeConfigSignature(editorConfig('one')));
  });

  it('bridges dirty state across page subscriptions', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const listener = vi.fn();
    const unsubscribe = subscribeOnlyOfficeDocumentState('project:report', listener);
    createCachedOnlyOfficeEditor({
      cacheKey: 'project:report',
      host,
      config: editorConfig(),
    });
    const events = capturedConfig?.events as {
      onDocumentStateChange: (event: { data?: boolean }) => void;
    };
    events.onDocumentStateChange({ data: true });
    unsubscribe();

    expect(listener).toHaveBeenLastCalledWith(true);
    destroyCachedOnlyOfficeEditor('project:report');
  });
});
