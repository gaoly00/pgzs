import { randomUUID } from 'crypto';

interface ForceSaveCommandResponse {
  error?: number;
  key?: string;
}

interface PendingForceSave {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const FORCE_SAVE_TIMEOUT_MS = 30_000;
const globalForceSaveState = globalThis as typeof globalThis & {
  __smartvalPendingOnlyOfficeForceSaves?: Map<string, PendingForceSave>;
};
const pendingForceSaves = globalForceSaveState.__smartvalPendingOnlyOfficeForceSaves
  ?? new Map<string, PendingForceSave>();
globalForceSaveState.__smartvalPendingOnlyOfficeForceSaves = pendingForceSaves;

function documentServerUrl(): string {
  return (process.env.ONLYOFFICE_INTERNAL_URL
    || process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL
    || 'http://localhost:8080').replace(/\/$/, '');
}

function removePendingForceSave(userdata: string): PendingForceSave | undefined {
  const pending = pendingForceSaves.get(userdata);
  if (!pending) return undefined;
  clearTimeout(pending.timer);
  pendingForceSaves.delete(userdata);
  return pending;
}

export function completeOnlyOfficeForceSave(userdata: string | undefined, error?: Error): void {
  if (!userdata) return;
  const pending = removePendingForceSave(userdata);
  if (!pending) return;
  if (error) pending.reject(error);
  else pending.resolve();
}

export async function forceSaveOnlyOfficeDocument(input: {
  key: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<'saved' | 'unchanged'> {
  const userdata = randomUUID();
  const timeoutMs = input.timeoutMs ?? FORCE_SAVE_TIMEOUT_MS;
  const completion = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingForceSaves.delete(userdata);
      reject(new Error('在线 Excel 保存超时，请稍后重试'));
    }, timeoutMs);
    pendingForceSaves.set(userdata, { resolve, reject, timer });
  });

  let response: Response;
  try {
    response = await (input.fetchImpl ?? fetch)(
      `${documentServerUrl()}/command?shardkey=${encodeURIComponent(input.key)}`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ c: 'forcesave', key: input.key, userdata }),
        cache: 'no-store',
      },
    );
  } catch (error) {
    removePendingForceSave(userdata);
    throw new Error(`无法连接在线 Excel 保存服务：${error instanceof Error ? error.message : '未知错误'}`);
  }

  if (!response.ok) {
    removePendingForceSave(userdata);
    throw new Error(`在线 Excel 保存请求失败（${response.status}）`);
  }

  const result = await response.json() as ForceSaveCommandResponse;
  if (result.error === 1 || result.error === 4) {
    removePendingForceSave(userdata);
    return 'unchanged';
  }
  if (result.error !== 0) {
    removePendingForceSave(userdata);
    throw new Error(`在线 Excel 保存失败（错误码 ${result.error ?? '未知'}）`);
  }

  await completion;
  return 'saved';
}
