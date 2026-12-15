import dotenv from 'dotenv';
import { databaseUrl } from '../pms/lib/config.mjs';
import { seedIfEmpty } from '../pms/lib/seed.mjs';
import { openStore } from '../pms/lib/store.mjs';

dotenv.config();
if (process.env.VERCEL_ENV === 'production' && process.env.PMS_SEED_REMOTE !== '1') {
  console.error('Refusing to seed production. Set PMS_SEED_REMOTE=1 only for an empty database you mean to fill with sample data.');
  process.exit(1);
}
if (databaseUrl() && process.env.PMS_SEED_REMOTE !== '1') {
  console.error('DATABASE_URL is set. Set PMS_SEED_REMOTE=1 to seed that database when it has no properties.');
  process.exit(1);
}
const store = await openStore();
const seeded = await seedIfEmpty(store);
console.log(seeded ? 'Sample portfolio loaded. Fictional people are marked demo and are not published.' : 'Properties already exist, so nothing was added.');
