import { Link } from 'react-router-dom';
import {
  CircleDot,
  Clock,
  ExternalLink,
  GitFork,
  Github,
  LoaderCircle,
  Pickaxe,
  Star,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { DomainId, Project, SyncHealth } from '../types';
import { useCamp } from '../context/CampContext';
import { World } from './World';
import { formatDate, resolveDisplayProject, statusLabel } from '../lib/rules';
import { PixelItem } from './PixelItem';
import osccLogo from '../Images/OSCClogo.png';

export function CampMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`camp-mark ${small ? 'small' : ''}`} aria-hidden='true'>
      <img src={osccLogo} alt='' />
    </span>
  );
}
export const DomainIcon = ({ id, size = 20 }: { id: DomainId; size?: number }) =>
  id === 'web-dev'
    ? <PixelItem name='table' size={size} />
    : id === 'cp-dsa'
    ? <PixelItem name='sword' size={size} />
    : <PixelItem name='potion' size={size} />;
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className='eyebrow'>
      <span aria-hidden='true'>■</span> {children}
    </p>
  );
}
export function PageHeading(
  { eyebrow, title, description, children }: {
    eyebrow: string;
    title: string;
    description: string;
    children?: ReactNode;
  },
) {
  return (
    <div className='page-heading'>
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1>{title}</h1>
        <p className='lead'>{description}</p>
      </div>
      {children}
    </div>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className='empty-state'>
      <Pickaxe size={32} />
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  );
}
export function Loading() {
  return (
    <div className='loading' role='status'>
      <LoaderCircle className='spin' size={22} /> Loading the camp…
    </div>
  );
}
export function Status({ value, text }: { value: string; text?: string }) {
  return <span className={`status status-${value}`}>{text || statusLabel(value)}</span>;
}
export function Avatar(
  { username, size = 'normal', avatarUrl }: {
    username: string;
    size?: 'normal' | 'small' | 'large';
    avatarUrl?: string;
  },
) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [avatarUrl]);
  const color = [...username].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4;
  return (
    <span className={`avatar avatar-${color} ${size}`} aria-label={`${username} avatar`}>
      {avatarUrl?.startsWith('https://') && !failed
        ? (
          <img
            src={avatarUrl}
            alt=''
            loading='lazy'
            referrerPolicy='no-referrer'
            onError={() => setFailed(true)}
          />
        )
        : username.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function ProjectThumbnail({ project }: { project: Project }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [project.thumbnail_url]);
  if (project.thumbnail_url?.startsWith('https://') && !failed) {
    return (
      <img
        src={project.thumbnail_url}
        alt={`${project.title} thumbnail`}
        className='project-thumbnail-img'
        loading='lazy'
        referrerPolicy='no-referrer'
        onError={() => setFailed(true)}
      />
    );
  }
  return <World biome={project.domain_id} compact />;
}

export function ProjectCard({ project }: { project: Project }) {
  const { data, preview } = useCamp();
  const domain = data.domains.find((d) => d.id === project.domain_id);
  const count = project.merged_prs ?? 0;
  const maintainer = project.owner_display_name || project.owner_username || project.repo_owner;
  const mentor = project.mentor_display_name || project.mentor_username;
  const display = resolveDisplayProject(project);
  const sourceBadge = project.source_type === 'mentor_personal'
    ? 'Mentor repo'
    : project.slot_number
    ? `Slot #${project.slot_number}`
    : '';
  return (
    <article className={`project-card ${project.domain_id}`}>
      <Link
        className='project-cover'
        to={`/projects/${project.id}`}
        aria-label={`Explore ${display.title}`}
      >
        <ProjectThumbnail project={project} />
        <span className='project-token' aria-hidden='true'>
          <PixelItem
            name={project.domain_id === 'web-dev'
              ? 'table'
              : project.domain_id === 'cp-dsa'
              ? 'sword'
              : 'potion'}
            size={34}
          />
        </span>
        <span className='cover-label'>
          <DomainIcon id={project.domain_id} size={14} />
          {domain?.name}
          {sourceBadge ? ` · ${sourceBadge}` : ''}
        </span>
      </Link>
      <div className='project-card-body'>
        <div className='project-title-row'>
          <h3>
            <Link to={`/projects/${project.id}`}>{display.title}</Link>
          </h3>
          <span className='small-cube' aria-hidden='true'>◇</span>
        </div>
        <span className='repo-reference'>{project.repo_owner}/{project.repo_name}</span>
        <div className='project-people-meta'>
          {mentor && (
            <span>
              <strong>Mentor:</strong> {mentor}
            </span>
          )}
          <span>
            <strong>Maintainer:</strong> {maintainer}
          </span>
        </div>
        <p>{display.description}</p>
        <div className='tags'>
          {project.tech_stack.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}
        </div>
        <ProjectRepoStats project={project} />
        <div className='project-card-footer'>
          <span>
            <Avatar
              username={project.owner_username || project.repo_owner}
              avatarUrl={project.owner_avatar_url}
              size='small'
            />{' '}
            {project.owner_username || project.repo_owner}
          </span>
          <span title={preview ? 'Illustrative preview activity' : 'Verified merged pull requests'}>
            <GitFork size={14} /> {count} merged
          </span>
        </div>
      </div>
    </article>
  );
}
export function Modal(
  {
    title,
    children,
    onClose,
    className,
  }: { title: string; children: ReactNode; onClose: () => void; className?: string },
) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className ? `modal ${className}` : 'modal'}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className='modal-header'>
        <h2>{title}</h2>
        <button className='icon-button' onClick={onClose} aria-label='Close dialog'>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function SignInPanel() {
  const { preview, signIn, enterPreview, notify } = useCamp();
  return (
    <div className='signin-panel panel'>
      <CampMark />
      <Eyebrow>Your adventure starts here</Eyebrow>
      <h1>
        Every builder<br />starts with a block.
      </h1>
      <p>
        Sign in to propose your project, follow mentor feedback, and see your contributions take
        shape.
      </p>
      {preview
        ? (
          <>
            <button className='button primary' onClick={() => enterPreview()}>
              <Pickaxe size={18} /> Explore preview workspace
            </button>
            <p className='fine-print'>
              Local preview. Sample projects and activity are illustrative. Changes stay in this
              browser.
            </p>
          </>
        )
        : (
          <>
            <button
              className='button primary'
              onClick={() => {
                void signIn().catch((error) => notify(error.message));
              }}
            >
              <Github size={18} /> Sign in with GitHub
            </button>
            <p className='fine-print'>
              Your repositories stay yours. Contributions happen on GitHub.
            </p>
          </>
        )}
      <Link className='text-link' to='/projects'>Browse the projects</Link>
    </div>
  );
}
export function External(
  { href, children, className = '' }: { href: string; children: ReactNode; className?: string },
) {
  return (
    <a href={href} className={className} target='_blank' rel='noopener noreferrer'>
      {children}
      <ExternalLink size={14} />
    </a>
  );
}

export function ReadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className='error-banner' role='alert'>
      <span>{message}</span>
      <button className='text-link' onClick={retry}>Retry this section</button>
    </div>
  );
}
export function Pagination(
  { page, total, pageSize = 25, onPage }: {
    page: number;
    total: number;
    pageSize?: number;
    onPage: (page: number) => void;
  },
) {
  if (total <= pageSize && page === 1) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav className='pagination' aria-label='Results pages'>
      <span>Page {page} of {pages} · {total} results</span>
      <button
        className='button secondary small-button'
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <button
        className='button secondary small-button'
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
export function SyncStatus({ health }: { health: SyncHealth }) {
  const { preview } = useCamp();
  return (
    <div className='sync-status'>
      <span className='sync-note'>
        <Clock size={14} />
        {preview
          ? 'Illustrative preview activity'
          : health.last_complete_sync_at
          ? `Last complete check: ${new Date(health.last_complete_sync_at).toLocaleString()}`
          : 'Awaiting the first complete sync'}
      </span>
      {!preview && (health.pending_projects + health.failed_projects > 0) && (
        <p>
          {health.pending_projects} projects awaiting a first contribution sync ·{' '}
          {health.failed_projects} need a retry. Existing totals are retained.
        </p>
      )}
      <p>
        {preview
          ? 'Sample data is isolated from the live camp.'
          : 'GitHub checks are scheduled every 30 minutes; scheduling delays may occur.'}
      </p>
    </div>
  );
}
export function QualityScoreBadge(
  { score, compact = false }: { score?: number | null; compact?: boolean },
) {
  if (score === null || score === undefined) {
    return (
      <span className='quality-badge quality-pending'>
        {compact ? 'Pending review' : 'Pending quality score'}
      </span>
    );
  }
  const tier = score === 0 ? 'zero' : score >= 8 ? 'high' : 'mid';
  const label = score === 0 ? (compact ? '0/10' : '0/10 · Invalid / spam') : `Quality: ${score}/10`;
  return (
    <span className={`quality-badge quality-${tier}`}>
      {compact && score > 0 ? `${score}/10` : label}
    </span>
  );
}

export function PrScoreForm({
  pullRequestId,
  initialScore,
  initialFeedback = '',
  onSave,
}: {
  pullRequestId: string;
  initialScore?: number | null;
  initialFeedback?: string;
  onSave: (pullRequestId: string, score: number, feedback: string) => Promise<void>;
}) {
  const [score, setScore] = useState<string>(
    typeof initialScore === 'number' ? String(initialScore) : '8',
  );
  const [feedback, setFeedback] = useState(initialFeedback);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setScore(typeof initialScore === 'number' ? String(initialScore) : '8');
  }, [initialScore, pullRequestId]);
  useEffect(() => {
    setFeedback(initialFeedback);
  }, [initialFeedback, pullRequestId]);

  return (
    <form
      className='pr-score-form'
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave(pullRequestId, Number(score), feedback);
        } finally {
          setBusy(false);
        }
      }}
    >
      <select
        aria-label='PR quality score'
        value={score}
        onChange={(e) => setScore(e.target.value)}
        disabled={busy}
      >
        <option value='10'>10 — Exceptional</option>
        <option value='9'>9 — Excellent</option>
        <option value='8'>8 — Very good</option>
        <option value='7'>7 — Good</option>
        <option value='6'>6 — Solid</option>
        <option value='5'>5 — Fair</option>
        <option value='4'>4 — Needs polish</option>
        <option value='3'>3 — Minimal</option>
        <option value='2'>2 — Very minimal</option>
        <option value='1'>1 — Trivial</option>
        <option value='0'>0 — Invalid / spam</option>
      </select>
      <input
        type='text'
        aria-label='Mentor feedback note'
        placeholder='Short quality feedback (optional)'
        maxLength={1000}
        value={feedback}
        onChange={(e) => setFeedback(e.target.value)}
        disabled={busy}
      />
      <button type='submit' className='button secondary small-button' disabled={busy}>
        {busy ? 'Saving…' : typeof initialScore === 'number' ? 'Update score' : 'Save score'}
      </button>
    </form>
  );
}

export function ProjectRepoStats({ project }: { project: Project }) {
  const { preview } = useCamp();
  const hasStars = typeof project.stars_count === 'number',
    hasIssues = typeof project.open_issues_count === 'number';
  const display = (count: number) =>
    new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(
      count,
    );
  const starLabel = hasStars ? `${project.stars_count} GitHub stars` : 'GitHub stars awaiting sync';
  const issueLabel = project.has_issues === false
    ? 'Issue tracker disabled'
    : hasIssues
    ? `${project.open_issues_count} open issues, excluding pull requests`
    : 'Open issues awaiting sync';
  const stars = (
    <>
      <Star size={14} />
      <span>{hasStars ? display(project.stars_count!) : '—'} stars</span>
    </>
  );
  const issues = (
    <>
      <CircleDot size={14} />
      <span>
        {project.has_issues === false
          ? 'Issues disabled'
          : `${hasIssues ? display(project.open_issues_count!) : '—'} open issues`}
      </span>
    </>
  );
  return (
    <div
      className='project-repo-stats'
      aria-label='GitHub repository statistics'
      title={preview
        ? 'Illustrative preview counts'
        : project.metadata_synced_at
        ? `Repository counts checked ${new Date(project.metadata_synced_at).toLocaleString()}`
        : 'Repository counts awaiting a complete sync'}
    >
      {!preview && hasStars
        ? (
          <a
            href={`${project.repo_url}/stargazers`}
            aria-label={starLabel}
            title={starLabel}
            target='_blank'
            rel='noopener noreferrer'
          >
            {stars}
          </a>
        )
        : <span aria-label={starLabel} title={starLabel}>{stars}</span>}
      {!preview && hasIssues && project.has_issues !== false
        ? (
          <a
            href={`${project.repo_url}/issues?q=is%3Aissue%20is%3Aopen`}
            aria-label={issueLabel}
            title={issueLabel}
            target='_blank'
            rel='noopener noreferrer'
          >
            {issues}
          </a>
        )
        : <span aria-label={issueLabel} title={issueLabel}>{issues}</span>}
      {!preview && project.metadata_synced_at && (
        <small className='repo-freshness'>Checked {formatDate(project.metadata_synced_at)}</small>
      )}
      {project.metadata_sync_error && <small>Last known counts · refresh delayed</small>}
      {(!hasStars || (!hasIssues && project.has_issues !== false)) && (
        <small>Awaiting GitHub sync</small>
      )}
    </div>
  );
}
