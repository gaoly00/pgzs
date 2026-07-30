/**
 * 用户名和密码验证规则
 */

const USERNAME_REGEX = /^[A-Za-z0-9]{6,}$/;
const DISPLAY_NAME_REGEX = /^[\p{Script=Han}A-Za-z0-9 .\u00b7-]+$/u;
const MIN_PASSWORD_LENGTH = 6;
const MIN_DISPLAY_NAME_LENGTH = 2;
const MAX_DISPLAY_NAME_LENGTH = 30;

export interface ValidationResult {
    valid: boolean;
    error?: string;
}

/** 验证用户名：仅字母+数字，至少 6 位 */
export function validateUsername(username: string): ValidationResult {
    if (!username || typeof username !== 'string') {
        return { valid: false, error: '用户名不能为空' };
    }
    const trimmed = username.trim();
    if (trimmed.length < 6) {
        return { valid: false, error: '用户名至少 6 个字符' };
    }
    if (!USERNAME_REGEX.test(trimmed)) {
        return { valid: false, error: '用户名仅允许字母和数字' };
    }
    return { valid: true };
}

/** 验证展示姓名：trim 后 2-30 个字符，仅允许中英文、数字、空格、点和连字符。 */
export function validateDisplayName(displayName: unknown): ValidationResult {
    if (typeof displayName !== 'string' || !displayName.trim()) {
        return { valid: false, error: '姓名不能为空' };
    }
    const trimmed = displayName.trim();
    if (trimmed.length < MIN_DISPLAY_NAME_LENGTH || trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
        return { valid: false, error: `姓名长度应为 ${MIN_DISPLAY_NAME_LENGTH}-${MAX_DISPLAY_NAME_LENGTH} 个字符` };
    }
    if (!DISPLAY_NAME_REGEX.test(trimmed)) {
        return { valid: false, error: '姓名仅允许中文、英文字母、数字、空格、间隔点和连字符' };
    }
    return { valid: true };
}

/** 验证密码：至少 6 位 */
export function validatePassword(password: string): ValidationResult {
    if (!password || typeof password !== 'string') {
        return { valid: false, error: '密码不能为空' };
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
        return { valid: false, error: `密码至少 ${MIN_PASSWORD_LENGTH} 个字符` };
    }
    return { valid: true };
}
