import mongoose from 'mongoose';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

const { EJSON } = mongoose.mongo.BSON;
// Barcha kolleksiyalarni backups/<sana>/<kolleksiya>.json ga yozadi (migratsiyadan oldin zaxira).
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dir = path.resolve(process.argv[2] || `backups/${stamp}`);
try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, autoIndex: false });
  mkdirSync(dir, { recursive: true });
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    const docs = await mongoose.connection.db.collection(name).find({}).toArray();
    writeFileSync(path.join(dir, `${name}.json`), EJSON.stringify(docs, null, 1));
    console.log(`${name}: ${docs.length}`);
  }
  console.log(`Zaxira: ${dir}`);
} catch (error) {
  console.error(`Zaxira olinmadi: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
