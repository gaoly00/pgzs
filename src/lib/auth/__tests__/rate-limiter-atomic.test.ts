import { randomUUID } from 'crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { getDb } from '@/lib/db/index';
import { checkRateLimit, recordFailure } from '@/lib/auth/rate-limiter';

const keys: string[] = [];

afterEach(() => {
    const db = getDb();
    for (const key of keys) {
        db.prepare('DELETE FROM rate_limits WHERE key = ?').run(key);
        db.prepare('DELETE FROM login_failures WHERE key = ?').run(key);
    }
    keys.length = 0;
});

describe('atomic SQLite rate limiting', () => {
    it('retains every sequential request and rejects the first request above the limit', () => {
        const key = `atomic-rate-${randomUUID()}`;
        keys.push(key);

        const allowed = Array.from({ length: 5 }, () => checkRateLimit(key, 5, 60_000));
        expect(allowed.map((result) => result.remaining)).toEqual([4, 3, 2, 1, 0]);
        expect(allowed.every((result) => result.allowed)).toBe(true);
        expect(checkRateLimit(key, 5, 60_000).allowed).toBe(false);

        const row = getDb().prepare('SELECT timestamps FROM rate_limits WHERE key = ?')
            .get(key) as { timestamps: string };
        expect(JSON.parse(row.timestamps)).toHaveLength(5);
    });

    it('atomically increments login failures through the lock threshold', () => {
        const key = `atomic-failure-${randomUUID()}`;
        keys.push(key);

        const results = Array.from({ length: 5 }, () => recordFailure(key));
        expect(results.map((result) => result.failureCount)).toEqual([1, 2, 3, 4, 5]);
        expect(results.slice(0, 4).every((result) => !result.locked)).toBe(true);
        expect(results[4].locked).toBe(true);

        const row = getDb().prepare('SELECT count, locked_until FROM login_failures WHERE key = ?')
            .get(key) as { count: number; locked_until: string | null };
        expect(row.count).toBe(5);
        expect(row.locked_until).not.toBeNull();
    });
});
