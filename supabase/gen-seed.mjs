// Generates supabase/migrations/..._catalog_seed.sql from src/lib/catalog.json
import { readFileSync, writeFileSync } from 'node:fs';
const c = JSON.parse(readFileSync(new URL('../src/lib/catalog.json', import.meta.url)));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
let sql = '-- Car catalog (generated from src/lib/catalog.json by supabase/gen-seed.mjs)\n';
sql += 'insert into brands (id, name, name_ar, group_name) values\n' +
  c.brands.map(b => `  (${b.id}, ${q(b.name)}, ${q(b.name_ar)}, ${q(b.group)})`).join(',\n') +
  '\non conflict (id) do update set name = excluded.name, name_ar = excluded.name_ar, group_name = excluded.group_name;\n\n';
sql += 'insert into car_models (id, brand_id, name, engine, year_from, year_to) values\n' +
  c.models.map(m => `  (${m.id}, ${m.brand}, ${q(m.name)}, ${q(m.engine)}, ${m.from}, ${m.to})`).join(',\n') +
  '\non conflict (id) do update set name = excluded.name, engine = excluded.engine, year_from = excluded.year_from, year_to = excluded.year_to;\n\n';
sql += "select setval(pg_get_serial_sequence('brands','id'), (select max(id) from brands));\n";
sql += "select setval(pg_get_serial_sequence('car_models','id'), (select max(id) from car_models));\n";
writeFileSync(new URL('./migrations/20261220000003_catalog_seed.sql', import.meta.url), sql);
console.log(`brands ${c.brands.length}, models ${c.models.length}`);
