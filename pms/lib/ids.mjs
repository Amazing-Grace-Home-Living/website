import { randomUUID } from 'node:crypto';

export function createId(prefix) {
  return `${prefix}_${randomUUID()}`;
}

export function stamp(record, now) {
  const at = now().toISOString();
  return { ...record, createdAt: record.createdAt || at, updatedAt: at };
}
