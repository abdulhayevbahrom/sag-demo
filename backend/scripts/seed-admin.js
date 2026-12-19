import mongoose from 'mongoose';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import '../src/config.js';
import { Employee } from '../src/models/management.js';
import { connectDatabase } from '../src/utils/database.js';
import { hashPassword } from '../src/utils/password.js';
import { password as passwordSchema } from '../src/validations/management.js';

try {
  await connectDatabase();
  if (await Employee.exists({ role: 'admin' })) {
    console.log('Administrator hisobi MongoDBda mavjud. Yangi hisob yaratilmadi.');
  } else {
    if (!stdin.isTTY) throw new Error('Owner parolini interaktiv terminalda kiriting.');
    const input = createInterface({ input: stdin, output: stdout });
    let password;
    try {
      password = passwordSchema.parse(await input.question('Owner paroli (kamida 10 belgi): '));
    } finally {
      input.close();
    }
    await Employee.create({ name: 'SAG Owner', username: 'admin', role: 'admin', passwordHash: await hashPassword(password) });
    console.log('Owner hisobi MongoDBda yaratildi.');
  }
} catch (error) {
  console.error(error.name === 'ZodError' ? 'Parol kamida 10 belgidan iborat bo‘lsin.' : `Owner yaratilmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
