import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';
import assert from 'node:assert/strict';

const db = new PrismaClient();
const redis = new Redis(process.env.REDIS_URL!, { lazyConnect: true, retryStrategy: () => null });
try {
  await db.$queryRaw`SELECT 1`;
  console.log('PostgreSQL OK');
  await redis.connect();
  assert.equal(await redis.ping(), 'PONG');
  console.log('Redis OK');
} finally {
  redis.disconnect();
  await db.$disconnect();
}
