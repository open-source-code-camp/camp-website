import { safeExternalUrl } from './validation.mjs';

export const SLOT_ALLOCATION_LABEL = 'slot-allocation';

export const SLOT_PR_TEMPLATE_CONTENT = [
  '## Pull Request Type',
  '',
  '- [ ] `slot-allocation` — Claim this slot and become maintainer (change `[ ]` to `[x]` to mark this PR as a slot proposal)',
  '',
  '## Labels (Optional — for contributor PRs)',
  '',
  '<!-- List comma-separated labels created on this repo Labels tab, e.g. Labels: bug, challenge-1 -->',
  'Labels:',
  '',
  '## Slot Allocation Proposal (Fill out when claiming a slot)',
  '',
  'Thumbnail: https://',
  'Tech: TypeScript, React',
  'Help needed: Describe where contributors can help',
  '',
  'Describe what you are building (at least 40 characters).',
].join('\n');

export const MENTOR_PR_TEMPLATE_CONTENT = [
  '## Labels (Optional)',
  '',
  '<!-- List comma-separated labels created on this repo Labels tab, e.g. Labels: bug, documentation, challenge-1 -->',
  'Labels:',
  '',
  '## Summary',
  '',
  'Describe what your pull request changes and which issue it addresses.',
].join('\n');

const AUTO_LABEL_SCRIPT_LINES = [
  'const pr = context.payload.pull_request;',
  "const title = String(pr.title || '');",
  "const body = String(pr.body || '').replace(/<!--[\\s\\S]*?-->/g, '');",
  '',
  'const candidates = new Set();',
  'const addToken = (raw) => {',
  '  const cleaned = String(raw || \'\').replace(/^[`\'"]+|[`\'"]+$/g, \'\').trim();',
  '  if (cleaned) candidates.add(cleaned.toLowerCase());',
  '};',
  '',
  'const titlePrefixMatch = title.trim().match(/^((?:\\[[^\\]]+\\]\\s*)+)/);',
  'if (titlePrefixMatch) {',
  '  for (const match of titlePrefixMatch[1].matchAll(/\\[([^\\]]+)\\]/g)) {',
  '    addToken(match[1]);',
  '  }',
  '}',
  '',
  'for (const line of body.split(/\\r?\\n/)) {',
  '  const boxMatch = line.match(/^[\\t ]*-\\s*\\[[xX]\\]\\s*(.+)$/);',
  '  if (boxMatch) {',
  '    const rest = boxMatch[1].trim();',
  '    const codeMatch = rest.match(/^`([^`]+)`/);',
  '    if (codeMatch) {',
  '      addToken(codeMatch[1]);',
  '    } else {',
  '      addToken(rest);',
  '      addToken(rest.split(/\\s+[—–-]\\s+|\\s*[:(]/)[0]);',
  '    }',
  '  }',
  '  const directiveMatch = line.match(/^[\\t ]*(?:labels?|type|category)\\s*:\\s*(.+)$/i);',
  '  if (directiveMatch) {',
  "    for (const part of directiveMatch[1].split(',')) {",
  '      addToken(part);',
  '    }',
  '  }',
  '}',
  '',
  'if (candidates.size === 0) {',
  "  core.info('No PR labels requested; skipping.');",
  '  return;',
  '}',
  '',
  'const repoLabels = await github.paginate(github.rest.issues.listLabelsForRepo, {',
  '  owner: context.repo.owner,',
  '  repo: context.repo.repo,',
  '  per_page: 100,',
  '});',
  'const allowedByLower = new Map();',
  'for (const label of repoLabels) {',
  '  if (label && label.name) {',
  '    allowedByLower.set(String(label.name).trim().toLowerCase(), label.name);',
  '  }',
  '}',
  '',
  'const existingOnPr = new Set(',
  "  (Array.isArray(pr.labels) ? pr.labels : []).map((l) => String(l.name || '').trim().toLowerCase()),",
  ');',
  'const toApply = [];',
  'for (const candidate of candidates) {',
  '  const canonical = allowedByLower.get(candidate);',
  '  if (canonical && !existingOnPr.has(canonical.toLowerCase()) && !toApply.includes(canonical)) {',
  '    toApply.push(canonical);',
  '  }',
  '}',
  '',
  'if (toApply.length === 0) {',
  "  core.info('No matching repository labels to add.');",
  '  return;',
  '}',
  '',
  'await github.rest.issues.addLabels({',
  '  owner: context.repo.owner,',
  '  repo: context.repo.repo,',
  '  issue_number: pr.number,',
  '  labels: toApply,',
  '});',
];

export function buildAutoLabelWorkflowContent({ workflowName = 'Auto-label Camp PRs' } = {}) {
  const indentedScript = AUTO_LABEL_SCRIPT_LINES.map((line) => (line ? `            ${line}` : ''));
  return [
    `name: ${workflowName}`,
    '',
    'on:',
    '  pull_request_target:',
    '    types: [opened, edited, reopened]',
    '',
    'permissions:',
    '  contents: read',
    '  pull-requests: write',
    '',
    'jobs:',
    '  label:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/github-script@v7',
    '        with:',
    '          script: |',
    ...indentedScript,
  ].join('\n') + '\n';
}

export const AUTO_LABEL_WORKFLOW_CONTENT = buildAutoLabelWorkflowContent({
  workflowName: 'Auto-label Slot Allocation PR',
});

export const MENTOR_AUTO_LABEL_WORKFLOW_CONTENT = buildAutoLabelWorkflowContent({
  workflowName: 'Auto-label Contributor PRs',
});

export function buildGitHubNewFileUrl({
  owner,
  repo,
  branch = 'main',
  filename,
  value,
}) {
  const cleanBranch = String(branch || 'main')
    .trim()
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/') || 'main';
  const params = new URLSearchParams();
  if (filename) params.set('filename', String(filename));
  if (value) params.set('value', String(value));
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/new/${cleanBranch}?${params.toString()}`;
}

export function hasGitHubSlotLabel(pull) {
  const labels = Array.isArray(pull?.labels) ? pull.labels : [];
  return labels.some((label) => {
    const name = String(typeof label === 'string' ? label : label?.name || '')
      .trim()
      .toLowerCase();
    return name === SLOT_ALLOCATION_LABEL || name === 'slot allocation';
  });
}

export function hasSlotAllocationLabel(pull) {
  if (hasGitHubSlotLabel(pull)) return true;
  const title = String(pull?.title || '').trim();
  if (/^(?:\[[^\]]+\]\s*)*\[slot[- ]allocation\]/i.test(title)) return true;
  const body = String(pull?.body || '').replace(/<!--[\s\S]*?-->/g, '');
  return (
    /^[\t ]*-\s*\[[xX]\]\s*.*slot[- ]allocation/im.test(body) ||
    /^[\t ]*(?:labels?|type|category)\s*:[^\r\n]*\bslot[- ]allocation\b/im.test(body)
  );
}

export function isGenericCommitTitle(title) {
  const clean = String(title || '').trim();
  if (!clean) return true;
  if (/^(?:update|create|add|edit|delete|remove|rename)\s+[^\s]+(?:\.[a-z0-9]+)?$/i.test(clean)) {
    return true;
  }
  if (/^(?:initial\s+commit|first\s+commit|patch[-\s]*\d*|wip|fix|test|readme(?:\.md)?)$/i.test(clean)) {
    return true;
  }
  return /^merge\s+pull\s+request\b/i.test(clean);
}

export function formatRepoSlugTitle(repoName) {
  const words = String(repoName || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words) return 'Camp Project';
  return words
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ')
    .slice(0, 100);
}

const DEFAULT_TEMPLATE_TECH = ['typescript', 'react'];

export function parseProposalFromPull(pull, fallbackRepoName = '') {
  const rawTitle = String(pull?.title || '')
    .replace(/^(?:\[[^\]]+\]\s*)+/, '')
    .trim();
  const hasCustomTitle = Boolean(rawTitle && !isGenericCommitTitle(rawTitle));
  const body = String(pull?.body || '').replace(/<!--[\s\S]*?-->/g, '').trim();
  const thumbMatch = body.match(/^(?:thumbnail(?:[\s_]+url)?|image)\s*:\s*(https:\/\/\S+)/im);
  const thumbnailUrl = thumbMatch ? safeExternalUrl(thumbMatch[1].trim()) || '' : '';
  const techMatch = body.match(/^(?:tech(?:[\s_]+stack)?|technologies)\s*:\s*(.+)$/im);
  const techStack = techMatch
    ? [...new Set(techMatch[1].split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 10)
    : [];
  const hasCustomTech = techStack.length > 0 && !(
    techStack.length === DEFAULT_TEMPLATE_TECH.length &&
    techStack.every((t, i) => t.toLowerCase() === DEFAULT_TEMPLATE_TECH[i])
  );
  const helpMatch = body.match(/^(?:help(?:[\s_]+needed)?|contributions?)\s*:\s*(.+)$/im);
  const rawHelp = helpMatch ? helpMatch[1].trim() : '';
  const isPlaceholderHelp = !rawHelp || /^describe where contributors can help\.?$/i.test(rawHelp);
  const helpNeeded = !isPlaceholderHelp
    ? rawHelp.slice(0, 1000)
    : 'Explore open issues and open a pull request on GitHub.';

  const cleanedBody = body
    .replace(/^##\s*(?:Pull Request Type|Labels|Slot Allocation Proposal).*$/gim, '')
    .replace(/^[\t ]*-\s*\[[ xX]?\]\s*.*slot[- ]allocation.*$/gim, '')
    .replace(/^[\t ]*(?:labels?|type|category)\s*:.*$/gim, '')
    .replace(/^(?:thumbnail(?:[\s_]+url)?|image|tech(?:[\s_]+stack)?|technologies|help(?:[\s_]+needed)?|contributions?)\s*:.*$/gim, '')
    .replace(/^Describe what you are building \(at least 40 characters\)\.?$/gim, '')
    .trim();
  const hasCustomDescription = cleanedBody.length >= 40;

  return {
    title: ((hasCustomTitle ? rawTitle : formatRepoSlugTitle(fallbackRepoName)) || 'Camp Project').slice(0, 100),
    description: hasCustomDescription
      ? cleanedBody.slice(0, 3000)
      : `Maintained camp project booked via slot allocation PR #${pull?.number || 1}.`,
    tech_stack: techStack,
    help_needed: helpNeeded,
    thumbnail_url: thumbnailUrl,
    has_custom_title: hasCustomTitle,
    has_custom_description: hasCustomDescription,
    has_custom_tech: hasCustomTech,
    has_custom_help: !isPlaceholderHelp,
  };
}
