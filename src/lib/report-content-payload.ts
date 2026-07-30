import type { ContentVersion } from '@/types/institution-workflow';

export function buildContentPayload(
  contents: Pick<ContentVersion, 'contentKey' | 'body'>[],
  options: { methodReason?: string | null } = {},
): Record<string, string> {
  const duplicateKeys = contents
    .map((content) => content.contentKey)
    .filter((key, index, keys) => keys.indexOf(key) !== index);
  if (duplicateKeys.length > 0) {
    throw new Error(`不能同时选择多个相同内容键的版本：${[...new Set(duplicateKeys)].join('、')}`);
  }
  const payload = Object.fromEntries(contents.map((content) => [content.contentKey, content.body]));
  if (options.methodReason !== undefined) {
    if (Object.hasOwn(payload, 'SV_METHOD_REASON')) {
      throw new Error('SV_METHOD_REASON is reserved for the project method reason');
    }
    payload.SV_METHOD_REASON = options.methodReason ?? '';
  }
  return payload;
}
