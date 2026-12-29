// A real Postgres server for the race and API tests: its own free port, its data in the system temp folder, and gone afterwards.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import EmbeddedPostgres from 'embedded-postgres';
import { become, type Db, type Who } from './bench';

export const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = s.address() as net.AddressInfo;
    s.close(() => resolve(port));
  });
});

/** One real connection, which is one server process. */
export interface Connection extends Db { pid: number; become(who: Who | 'owner'): Promise<void> }

export async function startServer() {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sala7ny-race-'));
  const log: string[] = [];
  const server = new EmbeddedPostgres({
    databaseDir: path.join(dir, 'db'), port, user: 'postgres', password: randomUUID(), persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], // our migrations contain Arabic
    // The data is thrown away, so it does not have to survive a power cut. Locks work the same.
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off'],
    onLog: (m) => { log.push(String(m)); }, onError: (m) => { log.push(String(m)); },
  });
  const clients: ReturnType<typeof server.getPgClient>[] = [];

  const stop = async () => {
    await Promise.allSettled(clients.map((c) => c.end()));
    try { await server.stop(); } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  };
  const connect = async (): Promise<Connection> => {
    const c = server.getPgClient('postgres', '127.0.0.1');
    c.on('error', () => {}); // the server may close first when we stop
    clients.push(c);
    await c.connect();
    const { rows } = await c.query('select pg_backend_pid() pid');
    return {
      pid: rows[0].pid,
      query: (sql, params) => c.query(sql, params),
      exec: (sql) => c.query(sql),
      become: async (who) => { await c.query(who === 'owner' ? `reset role; select set_config('request.jwt.claims', '', false)` : become(who, false)); },
    };
  };

  try {
    await server.initialise();
    await server.start();
  } catch (e) {
    await stop().catch(() => {});
    throw new Error(`Postgres did not start: ${e}\n${log.slice(-20).join('\n')}`);
  }
  return { connect, stop, dir, port };
}
