/**
 * POST /api/auth/login
 * 用户登录（含速率限制 + 防暴力锁定 + 后端验证码 + 防计时攻击 + 防 Bcrypt DoS）
 */

import { NextRequest, NextResponse } from 'next/server';
import { validateUsername, validatePassword } from '@/lib/auth/validators';
import { findUserByUsername } from '@/lib/auth/store';
import { verifyPassword } from '@/lib/auth/password';
import { createUserSession } from '@/lib/auth/session';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { verifyCaptchaCookie } from '@/lib/auth/captcha';
import {
    checkRateLimit,
    checkLockout,
    recordFailure,
    resetFailures,
} from '@/lib/auth/rate-limiter';

/**
 * 防计时攻击 Dummy Hash
 * 当用户不存在时，用此固定 bcrypt hash 执行一次虚假比对，
 * 消耗与真实密码验证相同的 CPU 时间，防止攻击者通过响应时间探测账号是否存在。
 */
const DUMMY_HASH = '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW';

/** Bcrypt 最大有效输入长度（超过此长度会截断，且可能被用于 DoS 攻击） */
const BCRYPT_MAX_BYTES = 72;

/** 从请求中提取客户端 IP */
function getClientIp(request: NextRequest): string {
    return (
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown'
    );
}

export async function POST(request: NextRequest) {
    try {
        const clientIp = getClientIp(request);

        // 1. IP 级速率限制：每分钟最多 10 次登录尝试
        const rateResult = checkRateLimit(`login:${clientIp}`, 10, 60_000);
        if (!rateResult.allowed) {
            const retryAfterSec = Math.ceil(rateResult.retryAfterMs / 1000);
            return NextResponse.json(
                { error: `请求过于频繁，请 ${retryAfterSec} 秒后重试` },
                {
                    status: 429,
                    headers: { 'Retry-After': String(retryAfterSec) },
                },
            );
        }

        const body = await request.json();
        const { username, password, captcha } = body;

        // 2. 后端验证码校验（必须在账号/密码验证之前）
        if (!captcha || typeof captcha !== 'string') {
            return NextResponse.json({ error: '请输入验证码' }, { status: 400 });
        }
        const captchaValid = await verifyCaptchaCookie(captcha);
        if (!captchaValid) {
            return NextResponse.json({ error: '验证码错误或已过期，请刷新后重试' }, { status: 400 });
        }

        // 3. Bcrypt DoS 防护：密码长度必须在 6-72 字节之间
        const passwordBytes = new TextEncoder().encode(password).length;
        if (passwordBytes > BCRYPT_MAX_BYTES) {
            return NextResponse.json(
                { error: `密码长度不能超过 ${BCRYPT_MAX_BYTES} 个字符` },
                { status: 400 },
            );
        }

        // 基本验证
        const usernameResult = validateUsername(username);
        if (!usernameResult.valid) {
            return NextResponse.json({ error: usernameResult.error }, { status: 400 });
        }

        const passwordResult = validatePassword(password);
        if (!passwordResult.valid) {
            return NextResponse.json({ error: passwordResult.error }, { status: 400 });
        }

        const normalized = username.trim().toLowerCase();

        // 🚨 防暴力锁号：失败 Key 使用 IP + 用户名组合
        //    黑客从 IP-A 暴力尝试只会锁定 IP-A 对该用户的访问，
        //    合法用户从 IP-B 仍可正常登录。
        const lockKey = `ip:${clientIp}:user:${normalized}`;

        // 4. 环境级锁定检查（IP + 用户名组合）
        const lockout = checkLockout(lockKey);
        if (lockout.locked) {
            const remainMin = Math.ceil(lockout.remainingMs / 60_000);
            // 不暴露账号存在状态，使用通用限流文案
            return NextResponse.json(
                { error: `当前环境尝试次数过多，请 ${remainMin} 分钟后再试` },
                { status: 429 },
            );
        }

        // 5. 查找用户
        const user = findUserByUsername(normalized);

        if (!user) {
            // 防计时攻击：执行一次虚假 bcrypt 比对，消耗相同 CPU 时间
            await verifyPassword(password, DUMMY_HASH);

            // 记录失败（IP + 用户名组合，不影响其他 IP）
            recordFailure(lockKey);
            return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 });
        }

        // 6. 验证密码
        const valid = await verifyPassword(password, user.passwordHash);
        if (!valid) {
            const result = recordFailure(lockKey);
            // 锁定后也不暴露账号存在状态
            const msg = result.locked
                ? '当前环境尝试次数过多，请 15 分钟后再试'
                : '用户名或密码错误';
            const statusCode = result.locked ? 429 : 401;
            return NextResponse.json({ error: msg }, { status: statusCode });
        }

        // 登录成功：重置该环境的失败计数
        resetFailures(lockKey);

        // 创建会话
        await createUserSession(user.id);

        // 审计日志
        writeAuditLog({
            action: AuditAction.USER_LOGIN,
            userId: user.id,
            username: user.username,
            tenantId: user.tenantId,
            details: `登录成功 (IP: ${clientIp})`,
        });

        return NextResponse.json({
            userId: user.id,
            username: user.username,
            role: user.role,
            tenantId: user.tenantId,
            message: '登录成功',
        });
    } catch (error) {
        console.error('[login] 服务端异常:', error);
        const message = error instanceof Error ? error.message : '未知错误';
        return NextResponse.json(
            { error: `服务暂时不可用，请稍后重试（${message}）` },
            { status: 500 },
        );
    }
}
