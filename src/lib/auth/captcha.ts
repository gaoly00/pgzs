/**
 * 后端 SVG 验证码生成器 + HMAC 签名 Cookie
 *
 * 安全特性：
 * - HttpOnly Cookie：前端 JS 无法读取验证码文本
 * - HMAC 签名含时间戳：防止重放攻击，验证码 3 分钟后自动失效
 * - 一次性使用：验证后立即清除 Cookie（无论对错）
 * - 防囤积：签名内容为 text:expiresAt，过期后即使签名正确也拒绝
 */

import crypto from 'crypto';
import { cookies } from 'next/headers';
import { getSessionSecret, hmacSignNode, timingSafeEqualNode } from './hmac';

const CAPTCHA_COOKIE = 'sv_captcha';
const CAPTCHA_TTL_SECONDS = 180; // 3 分钟

/** 生成 4 位随机验证码文本（排除易混淆字符：0/O、1/I/L） */
function randomText(): string {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('');
}

/** 随机颜色（深色，保证可读性） */
function randomColor(): string {
    const h = crypto.randomInt(360);
    return `hsl(${h}, 60%, 38%)`;
}

/** 生成验证码 SVG 图片 */
export function generateCaptchaSvg(text: string): string {
    const width = 130;
    const height = 48;
    const chars = text.split('');
    const charWidth = width / (chars.length + 1);

    let noiseLines = '';
    for (let i = 0; i < 3; i++) {
        const x1 = crypto.randomInt(width);
        const y1 = crypto.randomInt(height);
        const x2 = crypto.randomInt(width);
        const y2 = crypto.randomInt(height);
        noiseLines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="hsl(0,0%,70%)" stroke-width="1" opacity="0.5"/>`;
    }

    let textElements = '';
    chars.forEach((c, i) => {
        const x = charWidth * (i + 1) - 6;
        const y = 32 + crypto.randomInt(-4, 5);
        const rotate = crypto.randomInt(-15, 16);
        textElements += `<text x="${x}" y="${y}" transform="rotate(${rotate},${x},${y})" font-family="Arial,Helvetica,sans-serif" font-size="26" font-weight="bold" fill="${randomColor()}" text-anchor="middle">${c}</text>`;
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="hsl(0,0%,96%)" rx="6"/>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" fill="none" stroke="hsl(0,0%,85%)" stroke-width="1" rx="5"/>
  ${noiseLines}
  ${textElements}
</svg>`;
}

/**
 * 对验证码签名，格式：text:expiresAt.hmac
 * expiresAt 为 Unix 时间戳（秒），用于防止重放攻击。
 */
function signCaptcha(text: string, expiresAt: number): string {
    const payload = `${text}:${expiresAt}`;
    const sig = hmacSignNode(payload, getSessionSecret());
    return `${payload}.${sig}`;
}

/**
 * 验证签名 + 时间戳，返回验证码文本。返回 null 表示无效/过期/篡改。
 */
function verifyCaptcha(packed: string): string | null {
    const dotIndex = packed.lastIndexOf('.');
    if (dotIndex === -1) return null;

    const payload = packed.slice(0, dotIndex);
    const sig = packed.slice(dotIndex + 1);
    if (!payload || !sig) return null;

    // 验证 HMAC 签名
    const expected = hmacSignNode(payload, getSessionSecret());
    if (!timingSafeEqualNode(sig, expected)) return null;

    // 提取 text 和 expiresAt
    const colonIndex = payload.lastIndexOf(':');
    if (colonIndex === -1) return null;

    const text = payload.slice(0, colonIndex);
    const expiresAt = parseInt(payload.slice(colonIndex + 1), 10);
    if (!text || isNaN(expiresAt)) return null;

    // 校验过期时间
    const now = Math.floor(Date.now() / 1000);
    if (now > expiresAt) return null;

    return text;
}

/** 生成验证码并设置 HttpOnly Cookie，返回 SVG 字符串 */
export async function createCaptchaCookie(): Promise<string> {
    const text = randomText();
    const expiresAt = Math.floor(Date.now() / 1000) + CAPTCHA_TTL_SECONDS;
    const packed = signCaptcha(text, expiresAt);

    const cookieStore = await cookies();
    cookieStore.set(CAPTCHA_COOKIE, packed, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/api/auth',
        maxAge: CAPTCHA_TTL_SECONDS,
    });

    return generateCaptchaSvg(text);
}

/**
 * 从 Cookie 中提取并验证验证码文本。
 * - 验 HMAC 签名（防篡改）
 * - 验时间戳过期（防重放）
 * - 验证后立即清除 Cookie（防复用）
 */
export async function verifyCaptchaCookie(userInput: string): Promise<boolean> {
    const cookieStore = await cookies();
    const packed = cookieStore.get(CAPTCHA_COOKIE)?.value;

    // 立即清除 Cookie（一次性使用）
    cookieStore.delete(CAPTCHA_COOKIE);

    if (!packed) return false;

    const text = verifyCaptcha(packed);
    if (!text) return false;

    // 忽略大小写比对
    return text.toLowerCase() === userInput.trim().toLowerCase();
}
