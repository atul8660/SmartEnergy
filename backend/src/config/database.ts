import mongoose from 'mongoose';
import { env } from './env.js';

let isReplicaSet = false;

export async function connectDatabase(uri = env.mongodbUri): Promise<void> {
  if (mongoose.connection.readyState === 1) return;

  await mongoose.connect(uri, {
    maxPoolSize: 20,
    serverSelectionTimeoutMS: 5000,
  });

  try {
    const admin = mongoose.connection.db?.admin();
    const status = await admin?.command({ hello: 1 });
    isReplicaSet = Boolean(status?.setName);
  } catch {
    isReplicaSet = false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function withOptionalTransaction<T>(
  fn: (session: mongoose.ClientSession | null) => Promise<T>
): Promise<T> {
  if (!isReplicaSet) {
    return fn(null);
  }
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function getDatabaseHealth(): { connected: boolean; replicaSet: boolean } {
  return {
    connected: mongoose.connection.readyState === 1,
    replicaSet: isReplicaSet,
  };
}

