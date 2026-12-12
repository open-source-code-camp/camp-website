import { execFile, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
const args = [
  '-X',
  '-v',
  'ON_ERROR_STOP=1',
  '-A',
  '-t',
  ...(process.env.DATABASE_URL ? ['--dbname', process.env.DATABASE_URL] : []),
];
const query = (sql) =>
  execFileSync('psql', args, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
    .trim();
const name = query('select current_database()');
if (name !== 'oscc_test') {
  throw new Error(
    'Database tests reset schemas and run only in a disposable database named oscc_test.',
  );
}
const files = [
  'supabase/tests/bootstrap.sql',
  ...readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter((name) =>
    name.endsWith('.sql')
  ).sort().map((name) => `supabase/migrations/${name}`),
  'supabase/tests/camp.sql',
  'supabase/tests/read_models.sql',
  'supabase/tests/org_slots.sql',
];
for (const file of files) {
  try {
    query(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
  } catch (error) {
    console.error(`${file}: ${error.stderr?.toString() || error.message}`);
    process.exit(1);
  }
}
console.log(
  'Database permissions, workflow transitions, identity protection, replay deduplication, and capacity checks passed.',
);
const exec = promisify(execFile);
const approve = (repo) =>
  `begin; set local role service_role; select public.review_proposal('00000000-0000-0000-0000-000000000002',(select id from public.projects where github_repo_id=${repo}),'approved',''); select pg_sleep(0.4); commit;`;
const results = await Promise.allSettled(
  [2005, 2006].map((repo) => exec('psql', [...args, '-c', approve(repo)])),
);
assert.equal(
  results.filter((r) => r.status === 'fulfilled').length,
  1,
  'Exactly one simultaneous final-slot approval must succeed.',
);
assert.equal(
  query("select count(*) from public.projects where domain_id='game-dev' and status='approved'"),
  '1',
);
const failure = results.find((r) => r.status === 'rejected');
assert.match(failure.reason.stderr, /This domain is full/);
console.log(
  'Concurrent final-slot approval passed: one approval committed and one was rejected without overbooking.',
);
