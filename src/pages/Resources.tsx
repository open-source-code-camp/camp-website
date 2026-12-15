import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Github,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { External, PageHeading, ReadError, Status } from '../components/UI';
import { MICROSOFT_LEARN_PLANS, parseResourceProofUrl, resourceStatusLabel } from '../lib/resources';
import { useCampRead } from '../lib/use-camp-read';
import type { ResourcePlanId, ResourceProgress, ResourceProgressStatus } from '../types';

function ResourcePlanForm({
  planId,
  entry,
  onSave,
}: {
  planId: ResourcePlanId;
  entry?: ResourceProgress;
  onSave: (planId: ResourcePlanId, status: ResourceProgressStatus, url: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<ResourceProgressStatus>(entry?.status || 'not_started');
  const [url, setUrl] = useState(entry?.transcript_url || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatus(entry?.status || 'not_started');
  }, [entry?.status, planId]);
  useEffect(() => {
    setUrl(entry?.transcript_url || '');
  }, [entry?.transcript_url, planId]);

  const parsedProof = parseResourceProofUrl(url);
  const missingProofForCompleted = status === 'completed' && !url.trim();

  return (
    <form
      className='resource-progress-form'
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave(planId, status, url);
        } finally {
          setBusy(false);
        }
      }}
    >
      {entry?.review_note && !entry.verified && (
        <p className='resource-review-note' role='alert'>
          <strong>Organizer note:</strong> {entry.review_note}
        </p>
      )}
      <label>
        Your progress
        <select
          aria-label={`Progress status for ${planId}`}
          value={status}
          onChange={(e) => setStatus(e.target.value as ResourceProgressStatus)}
          disabled={busy}
        >
          <option value='not_started'>Not started</option>
          <option value='in_progress'>In progress</option>
          <option value='completed'>Completed</option>
        </select>
      </label>
      <label>
        Proof URL (Google Drive screenshot OR Microsoft Learn transcript)
        <input
          type='url'
          aria-label={`Proof URL for ${planId}`}
          placeholder='https://drive.google.com/file/d/.../view or https://learn.microsoft.com/...'
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={busy}
        />
      </label>
      {url.trim()
        ? (
          parsedProof.ok
            ? (
              <p className='resource-hint resource-hint-ok'>
                {parsedProof.kind === 'drive'
                  ? 'Google Drive screenshot detected — visible only to organizers.'
                  : parsedProof.learnShareId
                  ? 'Microsoft Learn transcript detected (share ID ready for verification).'
                  : 'Microsoft Learn URL detected (use your /transcript/<shareId> link if available).'}
              </p>
            )
            : <p className='resource-hint resource-hint-error'>{parsedProof.error}</p>
        )
        : missingProofForCompleted
        ? (
          <p className='resource-hint resource-hint-warn'>
            Submit either a Google Drive screenshot link or a Microsoft Learn transcript URL before
            marking Completed.
          </p>
        )
        : null}
      <button type='submit' className='button secondary small-button' disabled={busy}>
        {busy ? 'Saving…' : 'Save progress'}
      </button>
    </form>
  );
}

export function Resources() {
  const { user, preview, signIn, enterPreview, saveResourceProgress, notify } = useCamp();
  const dash = useCampRead('get_my_dashboard', { p_page: 1 }, Boolean(user));
  const progressList = dash.data?.resource_progress || [];
  const basicEntry = progressList.find((r) => r.plan_id === 'basic');
  const mergedPrs = dash.data?.summary?.merged_prs ?? 0;

  const shareUrl = user ? `${window.location.origin}/contributors/${user.username}#resources` : '';
  const handleCopyShare = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      notify('Shareable Microsoft Learn progress link copied.');
    } catch {
      notify(`Shareable progress URL: ${shareUrl}`);
    }
  };

  return (
    <div className='container page'>
      <PageHeading
        eyebrow='Microsoft Learn Plans'
        title='Learning resources & certificate prerequisite.'
        description='Complete curated Microsoft Learn paths alongside your open-source contributions. The Basic Foundation Plan is mandatory to receive the co-branded Certificate of Appreciation.'
      >
        {user && (
          <div className='resource-header-actions'>
            <Link to={`/contributors/${user.username}#resources`} className='button secondary small-button'>
              <Share2 size={15} /> View shareable profile
            </Link>
            <button type='button' className='button primary small-button' onClick={handleCopyShare}>
              <Share2 size={15} /> Copy shareable link
            </button>
          </div>
        )}
      </PageHeading>

      <div className='panel resource-guide-banner'>
        <div className='resource-guide-grid'>
          <div>
            <h3>
              <Github size={18} /> How to log in, track &amp; share your progress
            </h3>
            <ol className='resource-steps'>
              <li>
                <strong>Sign in with GitHub</strong> on Open Source Code Camp 2.0 so your builder
                profile tracks your plan milestones.
              </li>
              <li>
                Open any Microsoft Learn plan below and <strong>sign in on Microsoft Learn using
                your GitHub account</strong> (and click <em>Start / Agree to share progress</em>)
                so Microsoft Learn logs your completion under the Ambassador plan.
              </li>
              <li>
                Mark <strong>Completed</strong> here and submit <strong>either</strong>: (1) a{' '}
                <strong>Google Drive link</strong> to a screenshot showing your top-right profile
                popup (name &amp; email) alongside the{' '}
                <em>“Congrats on completing … plan!”</em> banner (set Drive access to{' '}
                <em>Anyone with the link can view</em> — Drive links stay private to organizers),{' '}
                <strong>or</strong> (2) your{' '}
                <strong>Microsoft Learn Shared Transcript URL</strong>.{' '}
                <Link to='/guide#microsoft-learn' className='text-link'>
                  See screenshot walkthrough
                </Link>
              </li>
            </ol>
          </div>
          <div className='certificate-checklist'>
            <h3>
              <Award size={18} /> Certificate eligibility
            </h3>
            <ul>
              <li>
                <ShieldCheck size={15} />
                <span>
                  <strong>Basic Plan (Mandatory):</strong>{' '}
                  {user
                    ? resourceStatusLabel(basicEntry).label
                    : 'Sign in with GitHub to track'}
                </span>
              </li>
              <li>
                <CheckCircle2 size={15} />
                <span>
                  <strong>Verified PRs:</strong>{' '}
                  {user ? `${mergedPrs} merged PR(s) recorded` : 'Submit PRs via Dec 15 – Jan 12'}
                </span>
              </li>
            </ul>
            {!user && (
              <div className='form-actions' style={{ marginTop: '0.75rem' }}>
                {preview
                  ? (
                    <button
                      type='button'
                      className='button primary small-button'
                      onClick={() => enterPreview('participant')}
                    >
                      <Github size={15} /> Explore preview tracker
                    </button>
                  )
                  : (
                    <button
                      type='button'
                      className='button primary small-button'
                      onClick={() => void signIn()}
                    >
                      <Github size={15} /> Sign in with GitHub
                    </button>
                  )}
              </div>
            )}
          </div>
        </div>
      </div>

      {dash.error && <ReadError message={dash.error} retry={dash.reload} />}

      <div className='resources-grid'>
        {MICROSOFT_LEARN_PLANS.map((plan) => {
          const entry = progressList.find((r) => r.plan_id === plan.id);
          const badge = resourceStatusLabel(entry);
          return (
            <section
              className={`panel resource-card ${plan.mandatory ? 'resource-card-mandatory' : ''}`}
              key={plan.id}
            >
              <div className='resource-card-head'>
                <span className={plan.mandatory ? 'mandatory-pill' : 'track-pill'}>
                  {plan.mandatory ? 'Mandatory for Certificate' : plan.trackLabel}
                </span>
                {user && <Status value={badge.tone} text={badge.label} />}
              </div>
              <h2>
                <BookOpen size={20} /> {plan.title}
              </h2>
              <p className='resource-card-desc'>{plan.description}</p>
              <div className='resource-card-links'>
                <External href={plan.url} className='button primary small-button'>
                  <ExternalLink size={15} /> Start plan on Microsoft Learn
                </External>
              </div>
              {user
                ? (
                  <ResourcePlanForm
                    planId={plan.id}
                    entry={entry}
                    onSave={async (planId, status, transcriptUrl) => {
                      try {
                        await saveResourceProgress(planId, status, transcriptUrl);
                        notify('Resource progress saved.');
                        dash.reload();
                      } catch (caught) {
                        notify(
                          caught instanceof Error ? caught.message : 'Could not save progress.',
                        );
                      }
                    }}
                  />
                )
                : (
                  <p className='fine-print'>
                    Sign in with GitHub to record your completion status and attach your Microsoft
                    Learn transcript link.
                  </p>
                )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
