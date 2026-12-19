import mongoose from 'mongoose';
import { config } from '../config.js';

export async function connectDatabase(uri = config.mongoUri) {
  if (!uri) throw new Error('MongoDB ulanish manzilini belgilang.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  const [hello] = await Promise.all([
    mongoose.connection.db.admin().command({ hello: 1 }),
    ...mongoose.modelNames().map(name => mongoose.model(name).init())
  ]);
  if (!hello.setName && hello.msg !== 'isdbgrid') {
    throw new Error('MongoDB replica set kerak. Atlas clusterni yoki mahalliy replica setni ishlating.');
  }
}
