// Development only (npm run dev:shared): keeps one demo database on this laptop, so a phone and the laptop share it.
// `apply: 'serve'` keeps it out of every build. The browser side is src/lib/store/shared.ts.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 20 * 1024 * 1024;

/** The database and its revision number. A save must name the revision it started from, or it is refused. */
export function openSharedDb(dir) {
  const file = path.join(dir, 'shared.json');
  let state;
  if (fs.existsSync(file)) {
    try { state = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`${file} can't be read. Delete it to start again from fresh demo data.`); }
  } else {
    // Starts at the time, so a deleted file never repeats a number a device still remembers.
    state = { rev: Date.now(), version: null, db: null };
  }
  const saved = new Map(); // recent save ids, so a save sent twice after a lost answer counts once
  return {
    read: () => state,
    save({ rev, version, db, id }) {
      if (saved.has(id)) return { ok: true, rev: saved.get(id) };
      if (rev !== state.rev) return { ok: false };
      const next = { rev: state.rev + 1, version, db };
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next));
      fs.renameSync(`${file}.tmp`, file); // never leaves a half-written file
      state = next;
      saved.set(id, next.rev);
      if (saved.size > 200) saved.delete(saved.keys().next().value);
      return { ok: true, rev: next.rev };
    },
  };
}

export function sharedDemo(dir = process.env.SHARED_DEMO_DIR || '.demo-data') {
  return {
    name: 'sala7ny-shared-demo',
    apply: 'serve',
    config: () => ({ server: { watch: { ignored: ['**/.demo-data/**'] } } }),
    configureServer(server) {
      const shared = openSharedDb(path.resolve(server.config.root, dir));
      server.middlewares.use('/__shared-demo', (req, res) => {
        const send = (status, body) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(body === undefined ? undefined : JSON.stringify(body));
        };
        if (req.method === 'GET') {
          const known = Number(new URL(req.url, 'http://x').searchParams.get('rev'));
          const now = shared.read();
          return known === now.rev ? send(200, { rev: now.rev, same: true }) : send(200, now);
        }
        // Asking for JSON also stops other websites from posting here.
        if (req.method !== 'PUT' || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(405, {});
        const chunks = []; let size = 0;
        req.on('data', (c) => { size += c.length; if (size <= MAX_BYTES) chunks.push(c); });
        req.on('end', () => {
          if (size > MAX_BYTES) return send(413, {});
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (!Number.isInteger(body.rev) || !body.id || !body.version || typeof body.db !== 'object' || !body.db) return send(400, {});
            const result = shared.save(body);
            // A refused save gets the latest data back, to try again on top of it. That isn't an error, so it's a 200.
            send(200, result.ok ? result : { ok: false, ...shared.read() });
          } catch (e) { server.config.logger.error(`Shared demo data was not saved: ${e.message}`); send(500, {}); }
        });
      });
      const print = server.printUrls;
      server.printUrls = () => {
        print();
        for (const url of server.resolvedUrls?.network ?? []) server.config.logger.info(`  ➜  On your phone, same Wi-Fi: ${url}app.html`);
      };
    },
  };
}
