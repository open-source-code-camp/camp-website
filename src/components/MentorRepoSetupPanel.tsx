import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FolderGit2,
  Github,
  Plus,
  ShieldCheck,
  Tag,
  Wrench,
} from 'lucide-react';
import type { Project } from '../types';
import {
  buildGitHubNewFileUrl,
  MENTOR_AUTO_LABEL_WORKFLOW_CONTENT,
  MENTOR_PR_TEMPLATE_CONTENT,
  parseRepository,
} from '../lib/rules';
import { External } from './UI';

const SUGGESTED_LABELS = [
  'bug',
  'enhancement',
  'documentation',
  'good first issue',
  'help wanted',
  'challenge-1',
  'challenge-2',
  'challenge-3',
];

function resolveRepoTarget(rawInput: string) {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  try {
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://github.com/${trimmed.replace(/^\/+/, '')}`;
    return parseRepository(candidate);
  } catch {
    return null;
  }
}

export function MentorRepoSetupPanel({
  personalRepos,
  selectedRepoId,
  onSelectRepoId,
  onOpenLinkRepo,
  preview = false,
}: {
  personalRepos: Project[];
  selectedRepoId: string;
  onSelectRepoId: (id: string) => void;
  onOpenLinkRepo: () => void;
  preview?: boolean;
}) {
  const [branch, setBranch] = useState('main');
  const [customRepoInput, setCustomRepoInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<'workflow' | 'template' | ''>('');

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(''), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const selectedProject = personalRepos.find((p) => p.id === selectedRepoId) || personalRepos[0];
  const parsedCustom = resolveRepoTarget(customRepoInput);
  const targetOwner = selectedRepoInputOwner(selectedRepoId, selectedProject, parsedCustom);
  const targetRepo = selectedRepoInputName(selectedRepoId, selectedProject, parsedCustom);
  const effectiveBranch = branch.trim() || 'main';
  const hasConcreteTarget = Boolean(targetOwner && targetRepo);

  const workflowCreateUrl = hasConcreteTarget
    ? buildGitHubNewFileUrl({
      owner: targetOwner,
      repo: targetRepo,
      branch: effectiveBranch,
      filename: '.github/workflows/auto-label.yml',
      value: MENTOR_AUTO_LABEL_WORKFLOW_CONTENT,
    })
    : '';
  const templateCreateUrl = hasConcreteTarget
    ? buildGitHubNewFileUrl({
      owner: targetOwner,
      repo: targetRepo,
      branch: effectiveBranch,
      filename: '.github/PULL_REQUEST_TEMPLATE.md',
      value: MENTOR_PR_TEMPLATE_CONTENT,
    })
    : '';

  const repoBaseUrl = hasConcreteTarget
    ? `https://github.com/${encodeURIComponent(targetOwner)}/${encodeURIComponent(targetRepo)}`
    : '';

  const copyText = async (key: 'workflow' | 'template', content: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      }
      setCopiedKey(key);
    } catch {
      setCopiedKey(key);
    }
  };

  return (
    <div className='repo-setup-stack'>
      <section className='panel'>
        <div className='panel-title'>
          <h2>Setup personal repo auto-labeling</h2>
          <Wrench size={20} />
        </div>
        <p className='sync-note'>
          Org slot repositories (<code>*-slot-*</code>) already run dynamic per-repo labeling
          automatically — maintainers just create labels on their GitHub Labels tab. For your{' '}
          <strong>personal mentor repositories</strong> (outside <code>open-source-code-camp</code>),
          follow the 4 steps below once per repository so fork contributors can request any label
          you create without needing repo write access.
        </p>

        <div className='repo-setup-target-bar'>
          {personalRepos.length > 0
            ? (
              <label>
                <span>Personal mentor repository</span>
                <select
                  aria-label='Select personal repository for setup'
                  value={selectedRepoId === '__custom__' ? '__custom__' : (selectedProject?.id || '')}
                  onChange={(e) => onSelectRepoId(e.target.value)}
                >
                  {personalRepos.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.repo_owner}/{repo.repo_name} ({repo.title})
                    </option>
                  ))}
                  <option value='__custom__'>Enter another GitHub repository…</option>
                </select>
              </label>
            )
            : (
              <div className='notice'>
                No personal repository linked yet.{' '}
                <button type='button' className='text-link' onClick={onOpenLinkRepo}>
                  Link your personal repository
                </button>{' '}
                or enter any <code>owner/repo</code> below to generate pre-filled GitHub links.
              </div>
            )}

          {(personalRepos.length === 0 || selectedRepoId === '__custom__') && (
            <label>
              <span>GitHub repository (owner/repo or URL)</span>
              <input
                type='text'
                value={customRepoInput}
                onChange={(e) => setCustomRepoInput(e.target.value)}
                placeholder='you/your-project'
              />
            </label>
          )}

          <label className='branch-field'>
            <span>Default branch</span>
            <input
              type='text'
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder='main'
            />
          </label>
        </div>

        <div className='repo-setup-actions'>
          <button type='button' className='button secondary small-button' onClick={onOpenLinkRepo}>
            <Plus size={15} /> Link another personal repo
          </button>
          {hasConcreteTarget && !preview && (
            <External href={repoBaseUrl} className='button secondary small-button'>
              Open {targetOwner}/{targetRepo}
            </External>
          )}
        </div>
      </section>

      <div className='repo-setup-steps'>
        <section className='panel repo-setup-step'>
          <div className='panel-title'>
            <h3>
              <Tag size={18} /> Step 1 · Create allowed labels on your repo
            </h3>
            {hasConcreteTarget && !preview && (
              <External href={`${repoBaseUrl}/labels`} className='button secondary small-button'>
                Open repo Labels
              </External>
            )}
          </div>
          <p>
            Go to your repository’s <strong>Issues → Labels</strong> tab on GitHub and create only
            the labels you want contributors to use. The workflow reads your repo’s labels at runtime
            and ignores anything not in that list, so contributors cannot invent spam labels and
            manual maintainer labels are never overwritten.
          </p>
          <div className='tag-row' aria-label='Suggested labels'>
            {SUGGESTED_LABELS.map((label) => (
              <span key={label} className='tag'>
                {label}
              </span>
            ))}
          </div>
        </section>

        <section className='panel repo-setup-step'>
          <div className='panel-title'>
            <h3>
              <FolderGit2 size={18} /> Step 2 · Add <code>.github/workflows/auto-label.yml</code>
            </h3>
            <div className='owned-actions'>
              {hasConcreteTarget && !preview && (
                <External href={workflowCreateUrl} className='button primary small-button'>
                  Create on GitHub
                </External>
              )}
              <button
                type='button'
                className='button secondary small-button'
                onClick={() => void copyText('workflow', MENTOR_AUTO_LABEL_WORKFLOW_CONTENT)}
              >
                {copiedKey === 'workflow' ? <Check size={14} /> : <Copy size={14} />}
                {copiedKey === 'workflow' ? 'Copied workflow' : 'Copy workflow YAML'}
              </button>
            </div>
          </div>
          <p>
            This safe metadata-only workflow reads <code>Labels: ...</code>, checked{' '}
            <code>- [x] &lt;label&gt;</code> boxes, or leading <code>[label]</code> title tags from
            fork PRs, intersects them with your repo’s existing labels via{' '}
            <code>listLabelsForRepo</code>, and attaches matches without checking out fork code.
          </p>
          <pre className='code-snippet'>
            <code>{MENTOR_AUTO_LABEL_WORKFLOW_CONTENT}</code>
          </pre>
        </section>

        <section className='panel repo-setup-step'>
          <div className='panel-title'>
            <h3>
              <Github size={18} /> Step 3 · Add <code>.github/PULL_REQUEST_TEMPLATE.md</code>
            </h3>
            <div className='owned-actions'>
              {hasConcreteTarget && !preview && (
                <External href={templateCreateUrl} className='button primary small-button'>
                  Create on GitHub
                </External>
              )}
              <button
                type='button'
                className='button secondary small-button'
                onClick={() => void copyText('template', MENTOR_PR_TEMPLATE_CONTENT)}
              >
                {copiedKey === 'template' ? <Check size={14} /> : <Copy size={14} />}
                {copiedKey === 'template' ? 'Copied template' : 'Copy PR template'}
              </button>
            </div>
          </div>
          <p>
            Gives fork contributors a pre-filled <code>Labels:</code> prompt when opening a PR.
            You can also add repo-specific checkboxes like <code>- [ ] bug</code> directly to
            this template if you prefer.
          </p>
          <pre className='code-snippet'>
            <code>{MENTOR_PR_TEMPLATE_CONTENT}</code>
          </pre>
        </section>

        <section className='panel repo-setup-step'>
          <div className='panel-title'>
            <h3>
              <ShieldCheck size={18} /> Step 4 · Allow <code>pull_request_target</code> in Actions Policies
            </h3>
            {hasConcreteTarget && !preview && (
              <External
                href={`${repoBaseUrl}/settings/actions`}
                className='button secondary small-button'
              >
                Open Actions Policies
              </External>
            )}
          </div>
          <p>
            GitHub blocks <code>pull_request_target</code> on public repositories by default unless
            explicitly permitted by a repository Actions policy:
          </p>
          <ol className='setup-checklist'>
            <li>
              In your repository, open <strong>Settings → Actions → Policies</strong> and click{' '}
              <strong>New policy</strong>.
            </li>
            <li>
              Name the policy (for example <code>Allow contributor PR auto-labeling</code>) and keep
              status <strong>Active</strong>.
            </li>
            <li>
              Under <strong>Target workflows</strong>, click{' '}
              <strong>Add target → Include by pattern</strong> and enter{' '}
              <code>.github/workflows/auto-label.yml</code>.
            </li>
            <li>
              Under <strong>Workflow execution protections</strong>, check{' '}
              <strong>Restrict events</strong> and select <code>pull_request_target</code> (leave{' '}
              <strong>Restrict actors</strong> and <strong>Require lockfile</strong> unchecked),
              then save.
            </li>
            <li>
              Open or edit a test fork PR containing <code>Labels: &lt;your-label&gt;</code> and
              verify the <strong>Auto-label Contributor PRs</strong> run succeeds on your{' '}
              {hasConcreteTarget && !preview
                ? <External href={`${repoBaseUrl}/actions`}>Actions tab</External>
                : <strong>Actions tab</strong>}
              .
            </li>
          </ol>
        </section>
      </div>
    </div>
  );
}

function selectedRepoInputOwner(
  selectedRepoId: string,
  selectedProject: Project | undefined,
  parsedCustom: { owner: string; name: string } | null,
) {
  if (selectedRepoId === '__custom__' || !selectedProject) {
    return parsedCustom?.owner || '';
  }
  return selectedProject.repo_owner;
}

function selectedRepoInputName(
  selectedRepoId: string,
  selectedProject: Project | undefined,
  parsedCustom: { owner: string; name: string } | null,
) {
  if (selectedRepoId === '__custom__' || !selectedProject) {
    return parsedCustom?.name || '';
  }
  return selectedProject.repo_name;
}
