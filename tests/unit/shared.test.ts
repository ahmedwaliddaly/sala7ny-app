import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, used by vite.config.ts
import { openSharedDb } from '../../scripts/shared-demo.mjs';
import { areaNow } from '../../src/lib/product';

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sala7ny-unit-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true }); });
const change = (rev: number, id: string, db: object) => ({ rev, id, version: 'v', db });

describe('shared demo data on the laptop', () => {
  it('refuses a save that started from an older revision', () => {
    const shared = openSharedDb(dir), { rev } = shared.read();
    expect(shared.save(change(rev, 'a', { n: 1 }))).toEqual({ ok: true, rev: rev + 1 });
    expect(shared.save(change(rev, 'b', { n: 2 }))).toEqual({ ok: false });
    expect(shared.read().db).toEqual({ n: 1 });
  });
  it('counts a save once when the answer got lost and it is sent again', () => {
    const shared = openSharedDb(dir), save = change(shared.read().rev, 'a', { n: 1 });
    expect(shared.save(save)).toEqual(shared.save(save));
    expect(shared.read().rev).toBe(save.rev + 1);
  });
  it('is still there after a restart', () => {
    const shared = openSharedDb(dir);
    shared.save(change(shared.read().rev, 'a', { n: 1 }));
    expect(openSharedDb(dir).read()).toEqual(shared.read());
  });
  it('never overwrites a file it cannot read', () => {
    fs.writeFileSync(path.join(dir, 'shared.json'), '{broken');
    expect(() => openSharedDb(dir)).toThrow('Delete it to start again');
  });
});

it('knows which sign-in a page belongs to', () => {
  for (const h of ['#/admin', '#/admin?x=1', '#/admin/x', '#/signin?for=admin', '#/signin?as=x&for=admin']) expect(areaNow('website', h), h).toBe('admin');
  for (const h of ['', '#/', '#/center', '#/signin', '#/signin?for=administrator', '#/administration']) expect(areaNow('website', h), h).toBe('center');
  expect(areaNow('customer', '#/admin')).toBe('customer');
});
