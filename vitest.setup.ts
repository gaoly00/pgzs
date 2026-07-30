import '@testing-library/jest-dom';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { cleanup } from '@testing-library/react';
import { closeDb, getDb } from './src/lib/db/index';

// Cleanup after each test
afterEach(() => {
  cleanup();
});

// Mock environment variables for tests
process.env.SESSION_SECRET = 'test-secret-key-for-vitest-testing';

// Initialize test database with test tenant
beforeAll(() => {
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
