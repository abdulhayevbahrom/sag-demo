import mongoose from 'mongoose';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { config } from '../src/config.js';
import { SuperAdmin } from '../src/models/super-admin.js';
import { hashPassword } from '../src/utils/password.js';

// Platforma egasi (super-admin) hisobini yaratadi yoki parolini almashtiradi: npm run superadmin [login]
const username = (process.argv[2] || 'owner').trim().toLowerCase();
try {
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw new Error('Login 3–40 ta lotin harfi, raqam yoki ._- bo‘lsin.');
  if (!stdin.isTTY) throw new Error('Parolni interaktiv terminalda kiriting.');
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000 });
  const input = createInterface({ input: stdin, output: stdout });
  let password;
  try { password = await input.question(`"${username}" uchun parol (kamida 12 belgi): `); } finally { input.close(); }
  if (password.length < 12) throw new Error('Parol kamida 12 belgidan iborat bo‘lsin.');
  const passwordHash = await hashPassword(password);
  const existing = await SuperAdmin.findOne({ username }).select('+tokenVersion');
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.tokenVersion += 1; // eski tokenlar bekor bo‘ladi
    await existing.save();
    console.log('Super-admin paroli yangilandi.');
  } else {
    await SuperAdmin.create({ username, passwordHash });
    console.log('Super-admin hisobi yaratildi.');
  }
} catch (error) {
  console.error(`Bajarilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
