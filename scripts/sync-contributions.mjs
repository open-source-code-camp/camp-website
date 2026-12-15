import { runCampSync } from '../server/sync-runner.mjs';

const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'GH_TOKEN'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Set ${name} in the trusted sync job environment.`);
}

const result = await runCampSync({
  url: process.env.SUPABASE_URL,
  serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  githubOrgToken: process.env.GITHUB_ORG_TOKEN || '',
  githubToken: process.env.GH_TOKEN || '',
});

console.log(`Sync complete: ${result.checked} repositories checked; ${result.failed} need a retry.`);
if (!result.ok) {
  console.error('The camp sync is incomplete; check pending projects and retry.');
  process.exitCode = 1;
}
