export interface OnlyOfficeEditorInstance {
  destroyEditor?: () => void;
}

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (
        placeholderId: string,
        config: Record<string, unknown>,
      ) => OnlyOfficeEditorInstance;
    };
  }
}

let pendingLoad: Promise<void> | null = null;
let pendingUrl: string | null = null;
const LOAD_TIMEOUT_MS = 15_000;

export function loadOnlyOfficeScript(documentServerUrl: string): Promise<void> {
  if (window.DocsAPI?.DocEditor) return Promise.resolve();

  const scriptUrl = `${documentServerUrl.replace(/\/$/, '')}/web-apps/apps/api/documents/api.js`;
  if (pendingLoad && pendingUrl === scriptUrl) return pendingLoad;

  pendingUrl = scriptUrl;
  const load = new Promise<void>((resolve, reject) => {
    let settled = false;
    let timeout: number | null = null;

    const settle = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timeout !== null) window.clearTimeout(timeout);
      callback();
    };
    const fail = (script: HTMLScriptElement, message: string) => {
      script.remove();
      settle(() => reject(new Error(message)));
    };
    const ready = (script: HTMLScriptElement) => {
      if (!window.DocsAPI?.DocEditor) {
        fail(script, 'ONLYOFFICE Docs API 已加载，但编辑器接口不可用');
        return;
      }
      script.dataset.onlyofficeLoaded = 'true';
      settle(resolve);
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[data-onlyoffice-docs-api="true"][src="${scriptUrl}"]`);
    if (existing) {
      if (existing.dataset.onlyofficeLoaded === 'true') {
        fail(existing, 'ONLYOFFICE Docs API 不可用');
        return;
      }
      timeout = window.setTimeout(() => fail(existing, 'ONLYOFFICE Docs API 加载超时'), LOAD_TIMEOUT_MS);
      existing.addEventListener('load', () => ready(existing), { once: true });
      existing.addEventListener('error', () => fail(existing, 'ONLYOFFICE Docs API 加载失败'), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.dataset.onlyofficeDocsApi = 'true';
    script.onload = () => ready(script);
    script.onerror = () => fail(script, 'ONLYOFFICE Docs API 加载失败');
    timeout = window.setTimeout(() => fail(script, 'ONLYOFFICE Docs API 加载超时'), LOAD_TIMEOUT_MS);
    document.body.appendChild(script);
  });

  pendingLoad = load.catch((error) => {
    pendingLoad = null;
    pendingUrl = null;
    throw error;
  });

  return pendingLoad;
}
