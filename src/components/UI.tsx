import { Link } from 'react-router-dom';
import { ExternalLink, GitFork, Github, LoaderCircle, Pickaxe, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import type { DomainId, Project } from '../types';
import { useCamp } from '../context/CampContext';
import { World } from './World';
import { statusLabel } from '../lib/rules';
import { PixelItem } from './PixelItem';

export function CampMark({ small = false }: { small?: boolean }) {
  return (
    <span className={`camp-mark ${small ? 'small' : ''}`} aria-hidden='true'>
      <svg viewBox='0 0 40 40'>
        <path d='m5 12 15-8 15 8-15 8Z' fill='#95e29d' />
        <path d='M5 12v16l15 9V20Z' fill='#c38956' />
        <path d='m20 20 15-8v16l-15 9Z' fill='#815632' />
        <path d='m14 8 6-3 6 3-6 4Z' fill='#d4f0a4' />
      </svg>
    </span>
  );
}
export const DomainIcon = ({ id, size = 20 }: { id: DomainId; size?: number }) =>
  id === 'web-dev'
    ? <PixelItem name='table' size={size} />
    : id === 'game-dev'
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
export function Status({ value }: { value: string }) {
  return <span className={`status status-${value}`}>{statusLabel(value)}</span>;
}
export function Avatar(
  { username, size = 'normal' }: { username: string; size?: 'normal' | 'small' | 'large' },
) {
  const color = [...username].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4;
  return (
    <span className={`avatar avatar-${color} ${size}`} aria-label={`${username} avatar`}>
      {username.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function ProjectCard({ project }: { project: Project }) {
  const { data, preview } = useCamp();
  const domain = data.domains.find((d) => d.id === project.domain_id);
  const count = data.contributions.filter((c) => c.project_id === project.id).length;
  return (
    <article className={`project-card ${project.domain_id}`}>
      <Link
        className='project-cover'
        to={`/projects/${project.id}`}
        aria-label={`Explore ${project.title}`}
      >
        <World biome={project.domain_id} compact />
        <span className='project-token' aria-hidden='true'>
          <PixelItem
            name={project.domain_id === 'web-dev'
              ? 'table'
              : project.domain_id === 'game-dev'
              ? 'sword'
              : 'potion'}
            size={34}
          />
        </span>
        <span className='cover-label'>
          <DomainIcon id={project.domain_id} size={14} />
          {domain?.name}
        </span>
      </Link>
      <div className='project-card-body'>
        <div className='project-title-row'>
          <h3>
            <Link to={`/projects/${project.id}`}>{project.title}</Link>
          </h3>
          <span className='small-cube' aria-hidden='true'>◇</span>
        </div>
        <p>{project.description}</p>
        <div className='tags'>
          {project.tech_stack.slice(0, 3).map((tag) => <span key={tag}>{tag}</span>)}
        </div>
        <div className='project-card-footer'>
          <span>
            <Avatar username={project.repo_owner} size='small' /> {project.repo_owner}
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
  { title, children, onClose }: { title: string; children: ReactNode; onClose: () => void },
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
      className='modal'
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
