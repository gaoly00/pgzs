/**
 * SQLite 单例连接
 *
 * WAL 模式 + 外键约束 + busy_timeout=5000
 * 数据库文件：data/smartval.db
 *
 * Schema 在首次连接时自动初始化。
 */

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { initSchema } from './schema';

const IS_VITEST = process.env.VITEST === 'true';
const TEST_WORKER_ID = process.env.VITEST_WORKER_ID || process.env.VITEST_POOL_ID || String(process.pid);
function getDbPath(): string {
    if (!IS_VITEST) return path.join(process.cwd(), 'data', 'smartval.db');
    return process.env.SMARTVAL_TEST_DB_PATH
        ?? path.join(os.tmpdir(), 'smartval-vitest', `smartval-${process.pid}-${TEST_WORKER_ID}.db`);
}

let _db: Database.Database | null = null;
let _schemaReady = false;
let activeDbPath: string | null = null;

export function getDb(): Database.Database {
    if (_db) {
        if (!_schemaReady) {
            _schemaReady = true;
            initSchema();
        }
        return _db;
    }

    activeDbPath = getDbPath();
    const dir = path.dirname(activeDbPath);
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }

    _db = new Database(activeDbPath);
    _db.pragma('journal_mode = WAL');
    _db.pragma('foreign_keys = ON');
    _db.pragma('busy_timeout = 5000');

    _schemaReady = true;
    initSchema();

    return _db;
}

export function closeDb(): void {
    if (_db) {
        _db.close();
        _db = null;
        _schemaReady = false;
    }
    if (IS_VITEST && activeDbPath) {
        for (const suffix of ['', '-wal', '-shm']) {
            fs.rmSync(`${activeDbPath}${suffix}`, { force: true });
        }
    }
    activeDbPath = null;
}
