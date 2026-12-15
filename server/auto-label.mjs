import { safeExternalUrl } from './validation.mjs';

export const SLOT_ALLOCATION_LABEL = 'slot-allocation';

export const SLOT_PR_TEMPLATE_CONTENT = [
  '## Pull Request Type',
  '',
  '<!-- Limit: 1 open slot-allocation PR per domain per contributor. Duplicate slot PRs in the same domain are auto-closed. -->',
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

export function slotAuthorKey(userId, userLogin) {
  const numericId = Number(userId);
  if (Number.isSafeInteger(numericId) && numericId > 0) return `id:${numericId}`;
  const login = String(userLogin || '').trim().toLowerCase();
  return login ? `login:${login}` : '';
}

/**
 * Identifies duplicate open `slot-allocation` PRs within each domain for the same GitHub author.
 * Keeps the earliest open PR (by created_at ASC, slot_number ASC, pr_number ASC) as primary
 * unless the author already holds a booked slot in that domain.
 */
export function analyzeDomainSlotPrConflicts({ domainSlots = [], openPrsBySlotId = new Map() }) {
  const conflicts = new Map();
  const slotsByDomain = new Map();
  for (const slot of Array.isArray(domainSlots) ? domainSlots : []) {
    if (!slot?.domain_id) continue;
    const list = slotsByDomain.get(slot.domain_id) || [];
    list.push(slot);
    slotsByDomain.set(slot.domain_id, list);
  }

  for (const slots of slotsByDomain.values()) {
    const bookedByAuthor = new Map();
    for (const slot of slots) {
      if (slot.status !== 'booked') continue;
      const key = slotAuthorKey(slot.booked_by_github_id, slot.booked_by_login);
      if (!key || bookedByAuthor.has(key)) continue;
      bookedByAuthor.set(key, {
        repo_name: slot.repo_name,
        pr_number: slot.booked_pr_number ?? null,
        slot_number: slot.slot_number ?? null,
      });
    }

    const prsByAuthor = new Map();
    for (const slot of slots) {
      if (slot.status !== 'open') continue;
      const pulls = openPrsBySlotId.get(slot.id) || [];
      for (const pr of pulls) {
        const isSlotAllocation = typeof pr.is_slot_allocation === 'boolean'
          ? pr.is_slot_allocation
          : hasSlotAllocationLabel(pr);
        if (!isSlotAllocation) continue;
        const prNumber = Number(pr.pr_number ?? pr.number);
        const authorId = pr.user_id ?? pr.user?.id;
        const authorLogin = pr.user_login ?? pr.user?.login ?? '';
        const authorKey = slotAuthorKey(authorId, authorLogin);
        if (!authorKey || !Number.isInteger(prNumber) || prNumber < 1) continue;
        const list = prsByAuthor.get(authorKey) || [];
        list.push({
          slot_id: slot.id,
          slot_number: Number(slot.slot_number || 0),
          repo_owner: slot.repo_owner,
          repo_name: slot.repo_name,
          pr_number: prNumber,
          created_at: String(pr.created_at || ''),
          author_login: String(authorLogin || ''),
        });
        prsByAuthor.set(authorKey, list);
      }
    }

    for (const [authorKey, authorPrs] of prsByAuthor.entries()) {
      authorPrs.sort((a, b) => {
        const timeA = Date.parse(a.created_at || '') || 0;
        const timeB = Date.parse(b.created_at || '') || 0;
        if (timeA !== timeB) return timeA - timeB;
        if (a.slot_number !== b.slot_number) return a.slot_number - b.slot_number;
        return a.pr_number - b.pr_number;
      });

      const booked = bookedByAuthor.get(authorKey);
      if (booked) {
        for (const item of authorPrs) {
          conflicts.set(`${item.slot_id}:${item.pr_number}`, {
            kind: 'already_booked',
            primary_repo: booked.repo_name,
            primary_pr_number: booked.pr_number,
          });
        }
        continue;
      }

      if (authorPrs.length > 1) {
        const [primary, ...duplicates] = authorPrs;
        conflicts.set(`${primary.slot_id}:${primary.pr_number}`, {
          kind: 'multiple_open_primary',
          primary_repo: primary.repo_name,
          primary_pr_number: primary.pr_number,
          duplicate_repos: duplicates.map((d) => `${d.repo_name} #${d.pr_number}`),
        });
        for (const dup of duplicates) {
          conflicts.set(`${dup.slot_id}:${dup.pr_number}`, {
            kind: 'duplicate_open',
            primary_repo: primary.repo_name,
            primary_pr_number: primary.pr_number,
          });
        }
      }
    }
  }

  return conflicts;
}
