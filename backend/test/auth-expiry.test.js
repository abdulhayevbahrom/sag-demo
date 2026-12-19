import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

test('login tokeni o‘n ikki soat amal qiladi', async () => {
  process.env.JWT_SECRET ??= randomUUID() + randomUUID();
  const { issueToken } = await import('../src/middlewares/auth.js');
  const token = issueToken({ _id: '507f1f77bcf86cd799439011', tokenVersion: 0 });
  const claims = jwt.decode(token);
  assert.equal(claims.exp - claims.iat, 12 * 60 * 60);
});
