import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll } from 'vitest';
import { Bench, prepare, type Grants } from './bench';

/** One database for all tests of a describe block. Each test runs in a transaction that is undone. */
export function usePglite(grants: Grants, upTo?: number) {
  let db: PGlite;
  let bench: Bench;
  beforeAll(async () => {
    db = await PGlite.create({ extensions: { pgcrypto } });
    await prepare(db, grants, upTo);
    bench = new Bench(db, grants);
  }, 60_000);
  afterAll(async () => { await db?.close(); });
  return (fn: (b: Bench) => Promise<void>) => async () => {
    await db.exec('begin');
    try { await fn(bench); } finally { await db.exec('rollback'); }
  };
}
