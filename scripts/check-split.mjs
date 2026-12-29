// Proves neither product ships the other's pages: follows every file each page loads and looks for text only the other has.
import fs from 'node:fs';
import path from 'node:path';

// One marker per page. Each must be found in its own product, or the marker itself is out of date.
const MARKS = {
  'app.html': ['bottomnav', 'car-actions', 'center-cover', 'center-hero', 'checkout', 'bookings.empty', 'progress-labels', 'manual-mark', 'acct.title'],
  'index.html': ['cta-band', 'cside-foot', 'c.capacityToday', 'c.week', 'fill-all', 'c.capacity.d', 'c.spent', 'c.insights.repeat', 'c.plan.value', 'c.setup.d', 'c.completeSave', 'a.suspend'],
};

// npm run dev:shared is for development. None of it may be in a build.
const DEV_ONLY = ['__shared-demo', 'shared.banner', 'err.sharedOffline', 'shared demo data did not answer', 'SharedStore', '.demo-data'];

function load(dir, page) {
  const seen = new Map();
  const visit = (file) => {
    if (seen.has(file) || !fs.existsSync(file)) return;
    const text = fs.readFileSync(file, 'utf8');
    seen.set(file, text);
    if (file.endsWith('.css')) return;
    for (const [, ref] of text.matchAll(/["'(]([\w./-]+\.(?:js|css))["')]/g)) {
      visit(ref.startsWith('/') ? path.join(dir, ref) : path.join(path.dirname(file), ref));
    }
  };
  visit(path.join(dir, page));
  return seen;
}

// Translation keys are matched with their quotes: a bare c.week would also match minified code like c.weekday.
const has = (text, mark) => text.includes(mark.includes('.') ? `"${mark}"` : mark);

let bad = 0;
for (const dir of ['dist', 'dist-demo'].filter((d) => fs.existsSync(d))) {
  for (const page of Object.keys(MARKS)) {
    const files = load(dir, page);
    const text = [...files.values()].join('\n');
    const other = Object.keys(MARKS).find((p) => p !== page);
    const missing = MARKS[page].filter((x) => !has(text, x));
    const leaked = MARKS[other].filter((x) => has(text, x));
    const dev = DEV_ONLY.filter((x) => text.includes(x));
    bad += missing.length + leaked.length + dev.length;
    console.log(`${dir}/${page}: ${files.size} files, own pages ${MARKS[page].length - missing.length}/${MARKS[page].length}, other product's pages ${leaked.length}, dev:shared parts ${dev.length}`
      + (missing.length ? ` MISSING ${missing}` : '') + (leaked.length ? ` LEAKED ${leaked}` : '') + (dev.length ? ` DEV ONLY ${dev}` : ''));
  }
}
process.exit(bad ? 1 : 0);
