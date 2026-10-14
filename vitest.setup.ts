import '@testing-library/jest-dom';
import { afterAll, afterEach, beforeAll, expect } from 'vitest';
import { cleanup } from '@testing-library/react';
import { closeDb, getDb } from './src/lib/db/index';
import crypto from 'crypto';
import os from 'os';
import path from 'path';

// Cleanup after each test
afterEach(() => {
  cleanup();
});

// Mock environment variables for tests
process.env.SESSION_SECRET = 'test-secret-key-for-vitest-testing';

// Initialize test database with test tenant
beforeAll(() => {
  const testPath = expect.getState().testPath ?? `worker-${process.pid}`;
  const testId = crypto.createHash('sha256').update(testPath).digest('hex').slice(0, 16);
  process.env.SMARTVAL_TEST_DB_PATH = path.join(os.tmpdir(), 'smartval-vitest', `smartval-${testId}.db`);
  const db = getDb();

  db.prepare('INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(
    'test-tenant-123',
    'Test Tenant',
    new Date().toISOString()
  );

  db.prepare('INSERT OR IGNORE INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    'test-user-456',
    'test-tenant-123',
    'testuser',
    'dummy-hash',
    'valuer',
    new Date().toISOString()
  );
});

afterAll(() => {
  closeDb();
});
