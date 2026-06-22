/**
 * GET /api/auth/captcha
 * 返回 SVG 验证码图片，同时将验证码文本经 HMAC 签名后存入 HttpOnly Cookie
 */

import { NextResponse } from 'next/server';
import { createCaptchaCookie } from '@/lib/auth/captcha';

export async function GET() {
    try {
        const svg = await createCaptchaCookie();
        return new NextResponse(svg, {
            headers: {
                'Content-Type': 'image/svg+xml',
                'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
                'Pragma': 'no-cache',
            },
        });
    } catch (error) {
        console.error('[captcha] 生成验证码失败:', error);
        return NextResponse.json({ error: '验证码生成失败' }, { status: 500 });
    }
}
