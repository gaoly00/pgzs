export function displayInstitutionName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

export function normalizeInstitutionName(value: string): string {
  return displayInstitutionName(value).replace(/\s/g, '').toLocaleLowerCase('zh-CN');
}

export function validateInstitutionName(value: unknown):
  | { valid: true; displayName: string; normalizedName: string }
  | { valid: false; error: string } {
  if (typeof value !== 'string') return { valid: false, error: '请输入机构全称' };
  const displayName = displayInstitutionName(value);
  if (displayName.length < 4) return { valid: false, error: '机构全称至少需要 4 个字符' };
  if (displayName.length > 100) return { valid: false, error: '机构全称不能超过 100 个字符' };
  return { valid: true, displayName, normalizedName: normalizeInstitutionName(displayName) };
}
