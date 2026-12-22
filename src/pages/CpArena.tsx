import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Github,
  Pencil,
  Pickaxe,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Trophy,
  X,
  ZoomIn,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { useCampRead } from '../lib/use-camp-read';
import {
  CP_DIFFICULTY_LABELS,
  CP_LANGUAGES,
  MAX_CP_SCREENSHOTS,
  formatDate,
  normalizeCpScreenshotUrls,
  resolveCpScreenshotPreviewUrl,
} from '../lib/rules';
import { PixelItem } from '../components/PixelItem';
import { Avatar, Empty, External, Loading, Modal, PageHeading, ReadError } from '../components/UI';
import type {
  CpDifficulty,
  CpImportedProblem,
  CpImportPlatform,
  CpLanguage,
  CpMentorSubmission,
  CpProblem,
  CpProblemInput,
  CpStandingRow,
  CpSubmission,
} from '../types';

type ArenaTab = 'problems' | 'standings' | 'mentor' | 'evaluator';

const SCORE_OPTIONS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

const STATUS_LABELS: Record<CpSubmission['status'], string> = {
  submitted: 'Submitted · Awaiting review',
  evaluated: 'Evaluated',
  needs_revision: 'Needs revision',
};

function submissionBadgeClass(status?: CpSubmission['status']) {
  if (status === 'evaluated') return 'status status-approved';
  if (status === 'needs_revision') return 'status status-changes_requested';
  return 'status status-pending';
}

function problemDefaultDraft(): CpProblemInput {
  return {
    id: null,
    week_number: 1,
    problem_code: '',
    title: '',
    difficulty: 'medium',
    statement: '',
    input_format: '',
    output_format: '',
    constraints_text: '',
    sample_input: '',
    sample_output: '',
    additional_requirements: '',
    deadline_at: '',
    is_published: true,
  };
}

function toDatetimeLocalValue(iso: string | null) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CpSubmissionEditor({
  problem,
  existing,
  onSaved,
  onPreviewZoom,
}: {
  problem: CpProblem;
  existing?: CpSubmission;
  onSaved: () => void;
  onPreviewZoom: (url: string, label: string) => void;
}) {
  const { user, preview, signIn, enterPreview, uploadCpScreenshot, submitCpSolution, notify } =
    useCamp();
  const [language, setLanguage] = useState<CpLanguage>(existing?.language || 'cpp');
  const [sourceCode, setSourceCode] = useState(existing?.source_code || '');
  const [programOutput, setProgramOutput] = useState(existing?.program_output || '');
  const [claimedTime, setClaimedTime] = useState(existing?.claimed_time_complexity || '');
  const [claimedSpace, setClaimedSpace] = useState(existing?.claimed_space_complexity || '');
  const [approachNotes, setApproachNotes] = useState(existing?.approach_notes || '');
  const [screenshots, setScreenshots] = useState<string[]>(existing?.screenshot_urls || []);
  const [driveUrl, setDriveUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setLanguage(existing?.language || 'cpp');
    setSourceCode(existing?.source_code || '');
    setProgramOutput(existing?.program_output || '');
    setClaimedTime(existing?.claimed_time_complexity || '');
    setClaimedSpace(existing?.claimed_space_complexity || '');
    setApproachNotes(existing?.approach_notes || '');
    setScreenshots(existing?.screenshot_urls || []);
    setDriveUrl('');
    setFeedbackMsg('');
    setErrorMsg('');
  }, [problem.id, existing?.id, existing?.updated_at, user?.id]);

  if (!user) {
    return (
      <div className='panel cp-arena-submit-card'>
        <div className='panel-title'>
          <h2>Submit solution</h2>
          <FileText size={18} />
        </div>
        <p className='lead'>
          Sign in with GitHub to submit your code, program output, complexity claims, and supporting
          screenshots for <strong>{problem.problem_code}</strong>.
        </p>
        {preview
          ? (
            <button
              type='button'
              className='button primary'
              onClick={() => enterPreview('participant')}
            >
              <Pickaxe size={16} /> Explore preview workspace
            </button>
          )
          : (
            <button
              type='button'
              className='button primary'
              onClick={() => {
                void signIn().catch((err) => notify(err.message));
              }}
            >
              <Github size={16} /> Sign in with GitHub
            </button>
          )}
      </div>
    );
  }

  if (existing?.status === 'evaluated') {
    const langLabel = CP_LANGUAGES.find((l) => l.id === existing.language)?.label ||
      existing.language;
    return (
      <div className='panel cp-arena-submit-card'>
        <div className='panel-title'>
          <div>
            <h2>Evaluated solution</h2>
            <p className='sync-note'>Language: {langLabel}</p>
          </div>
          <span className='status status-approved'>
            <CheckCircle2 size={14} /> {existing.total_score}/30 marks
          </span>
        </div>

        <div className='cp-score-summary-grid'>
          <div className='cp-score-metric'>
            <span>Time complexity</span>
            <strong>{existing.time_complexity_score ?? 0} / 10</strong>
          </div>
          <div className='cp-score-metric'>
            <span>Space complexity</span>
            <strong>{existing.space_complexity_score ?? 0} / 10</strong>
          </div>
          <div className='cp-score-metric'>
            <span>Overall structure</span>
            <strong>{existing.structure_score ?? 0} / 10</strong>
          </div>
          <div className='cp-score-metric cp-score-metric-total'>
            <span>Total score</span>
            <strong>{existing.total_score} / 30</strong>
          </div>
        </div>

        {existing.mentor_feedback && (
          <div className='notice cp-feedback-box'>
            <strong>Mentor feedback:</strong> {existing.mentor_feedback}
          </div>
        )}

        <div className='cp-readonly-meta'>
          {existing.claimed_time_complexity && (
            <span>Time claim: <code>{existing.claimed_time_complexity}</code></span>
          )}
          {existing.claimed_space_complexity && (
            <span>Space claim: <code>{existing.claimed_space_complexity}</code></span>
          )}
        </div>

        <label className='cp-field-label'>Submitted code</label>
        <pre className='code-preview'>{existing.source_code}</pre>

        {existing.program_output && (
          <>
            <label className='cp-field-label'>Program output</label>
            <pre className='code-preview'>{existing.program_output}</pre>
          </>
        )}

        {existing.approach_notes && (
          <>
            <label className='cp-field-label'>Approach & requirements response</label>
            <p className='cp-notes-block'>{existing.approach_notes}</p>
          </>
        )}

        {existing.screenshot_urls.length > 0 && (
          <div className='cp-shots-section'>
            <label className='cp-field-label'>Attached screenshots</label>
            <div className='cp-shots-grid'>
              {existing.screenshot_urls.map((url, idx) => (
                <button
                  type='button'
                  key={`${url}-${idx}`}
                  className='cp-shot-card'
                  onClick={() => onPreviewZoom(url, `${problem.problem_code} screenshot ${idx + 1}`)}
                >
                  <img
                    src={resolveCpScreenshotPreviewUrl(url)}
                    alt={`${problem.problem_code} screenshot ${idx + 1}`}
                    referrerPolicy='no-referrer'
                  />
                  <span><ZoomIn size={13} /> Zoom #{idx + 1}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className='fine-print'>
          Evaluated submissions are locked so standings stay consistent.
        </p>
      </div>
    );
  }

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');
    if (screenshots.length >= MAX_CP_SCREENSHOTS) {
      setErrorMsg(`Attach at most ${MAX_CP_SCREENSHOTS} screenshots per submission.`);
      return;
    }
    setUploading(true);
    try {
      const next = [...screenshots];
      for (const file of Array.from(files)) {
        if (next.length >= MAX_CP_SCREENSHOTS) break;
        const url = await uploadCpScreenshot(file);
        if (!next.includes(url)) next.push(url);
      }
      setScreenshots(next);
      setFeedbackMsg('Screenshot attached to your submission.');
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'Could not upload screenshot.';
      setErrorMsg(msg);
      notify(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleAddDriveLink = () => {
    setErrorMsg('');
    const trimmed = driveUrl.trim();
    if (!trimmed) return;
    if (screenshots.length >= MAX_CP_SCREENSHOTS) {
      setErrorMsg(`Attach at most ${MAX_CP_SCREENSHOTS} screenshots per submission.`);
      return;
    }
    try {
      const validated = normalizeCpScreenshotUrls([trimmed], '', false);
      const next = [...screenshots];
      for (const url of validated) {
        if (!next.includes(url)) next.push(url);
      }
      setScreenshots(next);
      setDriveUrl('');
      setFeedbackMsg('Google Drive screenshot linked.');
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'Enter a valid Google Drive file URL.';
      setErrorMsg(msg);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg('');
    setFeedbackMsg('');
    setSubmitting(true);
    try {
      await submitCpSolution({
        problem_id: problem.id,
        language,
        source_code: sourceCode,
        program_output: programOutput,
        claimed_time_complexity: claimedTime,
        claimed_space_complexity: claimedSpace,
        approach_notes: approachNotes,
        screenshot_urls: screenshots,
      });
      setFeedbackMsg('Solution saved and queued for mentor evaluation.');
      notify(`Solution submitted for ${problem.problem_code}.`);
      onSaved();
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'Could not submit solution.';
      setErrorMsg(msg);
      notify(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className='panel cp-arena-submit-card'>
      <div className='panel-title'>
        <div>
          <h2>Solution studio</h2>
          <p className='sync-note'>
            {existing
              ? 'Update your submission until a mentor finalizes marks.'
              : 'Your source code and screenshots remain private to you and CP & DSA mentors.'}
          </p>
        </div>
        {existing && (
          <span className={submissionBadgeClass(existing.status)}>
            {STATUS_LABELS[existing.status]}
          </span>
        )}
      </div>

      {existing?.status === 'needs_revision' && existing.mentor_feedback && (
        <div className='notice cp-feedback-warning'>
          <strong>Mentor requested revision:</strong> {existing.mentor_feedback}
          {(existing.time_complexity_score !== null ||
            existing.space_complexity_score !== null ||
            existing.structure_score !== null) && (
            <div className='sync-note'>
              Draft marks — Time: {existing.time_complexity_score ?? 0}/10 · Space:{' '}
              {existing.space_complexity_score ?? 0}/10 · Structure: {existing.structure_score ?? 0}/10
            </div>
          )}
        </div>
      )}

      {errorMsg && <div className='error-banner' role='alert'>{errorMsg}</div>}
      {feedbackMsg && <div className='notice' role='status'>{feedbackMsg}</div>}

      <form className='form-grid' onSubmit={handleSubmit}>
        <div className='cp-editor-meta-grid'>
          <div className='field'>
            <label htmlFor='cp-language'>Programming language</label>
            <select
              id='cp-language'
              value={language}
              onChange={(e) => setLanguage(e.target.value as CpLanguage)}
              disabled={submitting}
            >
              {CP_LANGUAGES.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </div>
          <div className='field'>
            <label htmlFor='cp-time-complexity'>Claimed Time Complexity</label>
            <input
              id='cp-time-complexity'
              type='text'
              maxLength={120}
              placeholder='e.g. O(n log n)'
              value={claimedTime}
              onChange={(e) => setClaimedTime(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div className='field'>
            <label htmlFor='cp-space-complexity'>Claimed Space Complexity</label>
            <input
              id='cp-space-complexity'
              type='text'
              maxLength={120}
              placeholder='e.g. O(n)'
              value={claimedSpace}
              onChange={(e) => setClaimedSpace(e.target.value)}
              disabled={submitting}
            />
          </div>
        </div>

        <div className='field'>
          <label htmlFor='cp-source-code'>Source code</label>
          <textarea
            id='cp-source-code'
            className='code-editor'
            rows={12}
            required
            maxLength={30000}
            placeholder='Paste your complete solution here...'
            value={sourceCode}
            onChange={(e) => setSourceCode(e.target.value)}
            disabled={submitting}
          />
          <small className='fine-print'>{sourceCode.length} / 30,000 characters</small>
        </div>

        <div className='field'>
          <label htmlFor='cp-program-output'>Program / sample output</label>
          <textarea
            id='cp-program-output'
            className='code-editor'
            rows={4}
            maxLength={10000}
            placeholder='Paste terminal output on sample & edge test cases...'
            value={programOutput}
            onChange={(e) => setProgramOutput(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className='field'>
          <label htmlFor='cp-approach-notes'>Approach & additional requirements notes</label>
          <textarea
            id='cp-approach-notes'
            rows={3}
            maxLength={4000}
            placeholder='Summarize your algorithm, proof / invariants, and edge cases checked...'
            value={approachNotes}
            onChange={(e) => setApproachNotes(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className='cp-shots-uploader'>
          <div className='cp-shots-uploader-head'>
            <div>
              <strong>Additional screenshots ({screenshots.length} / {MAX_CP_SCREENSHOTS})</strong>
              <p className='sync-note'>
                Upload PNG, JPEG, or WebP images (max 3 MB) or attach public Google Drive file URLs.
              </p>
            </div>
            <label className='button secondary small-button cp-upload-label' htmlFor='cp-screenshot-upload'>
              <Plus size={14} /> {uploading ? 'Uploading…' : 'Upload screenshot'}
            </label>
            <input
              id='cp-screenshot-upload'
              type='file'
              accept='image/png,image/jpeg,image/webp'
              multiple
              disabled={uploading || submitting || screenshots.length >= MAX_CP_SCREENSHOTS}
              onChange={(e) => {
                void handleFileUpload(e.target.files);
                e.currentTarget.value = '';
              }}
              className='sr-only'
            />
          </div>

          <div className='cp-drive-row'>
            <label htmlFor='cp-drive-url' className='sr-only'>Google Drive screenshot URL</label>
            <input
              id='cp-drive-url'
              type='url'
              placeholder='https://drive.google.com/file/d/.../view (Anyone with link)'
              value={driveUrl}
              onChange={(e) => setDriveUrl(e.target.value)}
              disabled={uploading || submitting || screenshots.length >= MAX_CP_SCREENSHOTS}
            />
            <button
              type='button'
              className='button secondary small-button'
              disabled={!driveUrl.trim() || uploading || submitting || screenshots.length >= MAX_CP_SCREENSHOTS}
              onClick={handleAddDriveLink}
            >
              Add Drive link
            </button>
          </div>

          {screenshots.length > 0 && (
            <div className='cp-shots-grid'>
              {screenshots.map((url, idx) => (
                <div className='cp-shot-card cp-shot-editable' key={`${url.slice(0, 64)}-${idx}`}>
                  <button
                    type='button'
                    className='cp-shot-thumb-btn'
                    onClick={() => onPreviewZoom(url, `${problem.problem_code} screenshot ${idx + 1}`)}
                    aria-label={`Preview screenshot ${idx + 1}`}
                  >
                    <img
                      src={resolveCpScreenshotPreviewUrl(url)}
                      alt={`Attached screenshot ${idx + 1}`}
                      referrerPolicy='no-referrer'
                    />
                  </button>
                  <div className='cp-shot-actions'>
                    <span>Shot #{idx + 1}</span>
                    <button
                      type='button'
                      className='text-link'
                      aria-label={`Remove screenshot ${idx + 1}`}
                      onClick={() => setScreenshots((curr) => curr.filter((_, i) => i !== idx))}
                    >
                      <X size={14} /> Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className='cp-submit-bar'>
          <button
            type='submit'
            className='button primary'
            disabled={submitting || uploading}
          >
            <Save size={16} />
            {submitting
              ? 'Saving solution…'
              : existing
              ? 'Update solution'
              : 'Submit solution'}
          </button>
        </div>
      </form>
    </div>
  );
}

function CpStandingsTable({
  problems,
  standings,
  selectedWeek,
  searchQuery = '',
  onClearFilters,
}: {
  problems: CpProblem[];
  standings: CpStandingRow[];
  selectedWeek: number | null;
  searchQuery?: string;
  onClearFilters?: () => void;
}) {
  const q = searchQuery.trim().toLowerCase();
  const visibleStandings = q
    ? standings.filter(
      (r) =>
        r.username.toLowerCase().includes(q) ||
        (r.display_name || '').toLowerCase().includes(q),
    )
    : standings;
  const evaluatedCount = standings.reduce((sum, r) => sum + r.solved_count, 0);
  const publishedProblems = problems.filter((p) => p.is_published);

  return (
    <section className='panel cp-standings-panel'>
      <div className='panel-title'>
        <div>
          <h2>
            {selectedWeek ? `Week ${selectedWeek} standings` : 'Overall CP & DSA standings'}
          </h2>
          <p className='sync-note'>
            Ranked by total rubric marks (Time 10 + Space 10 + Structure 10 = 30 per problem). Mentors
            are excluded from standings.
          </p>
        </div>
        <Link to='/leaderboard?domain=cp-dsa' className='button secondary small-button'>
          <Trophy size={15} /> Camp Leaderboard
        </Link>
      </div>

      <div className='cp-standings-stats'>
        <span><b>{standings.length}</b> ranked participants</span>
        <span><b>{publishedProblems.length}</b> problems</span>
        <span><b>{evaluatedCount}</b> evaluated solutions</span>
        <span><b>30</b> max marks / problem</span>
      </div>

      {visibleStandings.length === 0
        ? (
          <Empty title={q ? 'No matching participants found.' : 'No evaluated solutions yet.'}>
            <p>
              {q
                ? 'Try a different username/name or clear your search filter.'
                : 'Standings update automatically as soon as CP & DSA mentors grade submissions.'}
            </p>
            {(q || selectedWeek !== null) && onClearFilters && (
              <button type='button' className='button secondary' onClick={onClearFilters}>
                Clear filters
              </button>
            )}
          </Empty>
        )
        : (
          <div className='table-scroll'>
            <table className='data-table cp-standings-table'>
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Participant</th>
                  <th>Solved</th>
                  <th>Time</th>
                  <th>Space</th>
                  <th>Structure</th>
                  {publishedProblems.map((p) => (
                    <th key={p.id} title={p.title}>{p.problem_code}</th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {visibleStandings.map((row) => (
                  <tr key={row.profile_id}>
                    <td>
                      <span className={`rank-pill rank-${row.rank <= 3 ? row.rank : 'other'}`}>
                        #{row.rank}
                      </span>
                    </td>
                    <td>
                      <Link to={`/contributors/${row.username}`} className='contributor-cell'>
                        <Avatar username={row.username} avatarUrl={row.avatar_url} size='small' />
                        <span>
                          <strong>{row.display_name || row.username}</strong>
                          <small>@{row.username}</small>
                        </span>
                      </Link>
                    </td>
                    <td>{row.solved_count}</td>
                    <td>{row.time_score}</td>
                    <td>{row.space_score}</td>
                    <td>{row.structure_score}</td>
                    {publishedProblems.map((p) => {
                      const pts = row.problem_scores?.[p.id];
                      return (
                        <td key={p.id} className='cp-cell-score'>
                          {typeof pts === 'number' ? pts : '—'}
                        </td>
                      );
                    })}
                    <td>
                      <strong>{row.total_score}</strong>
                      {row.avg_score !== null && (
                        <small className='sync-note'> ({row.avg_score}/30 avg)</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

function CpMentorSubmissionCard({
  submission,
  onGraded,
  onPreviewZoom,
}: {
  submission: CpMentorSubmission;
  onGraded: () => void;
  onPreviewZoom: (url: string, label: string) => void;
}) {
  const { gradeCpSubmission, notify } = useCamp();
  const [timeScore, setTimeScore] = useState<number>(submission.time_complexity_score ?? 8);
  const [spaceScore, setSpaceScore] = useState<number>(submission.space_complexity_score ?? 8);
  const [structureScore, setStructureScore] = useState<number>(submission.structure_score ?? 8);
  const [status, setStatus] = useState<'evaluated' | 'needs_revision'>(
    submission.status === 'needs_revision' ? 'needs_revision' : 'evaluated',
  );
  const [feedback, setFeedback] = useState(submission.mentor_feedback || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTimeScore(submission.time_complexity_score ?? 8);
    setSpaceScore(submission.space_complexity_score ?? 8);
    setStructureScore(submission.structure_score ?? 8);
    setStatus(submission.status === 'needs_revision' ? 'needs_revision' : 'evaluated');
    setFeedback(submission.mentor_feedback || '');
  }, [
    submission.id,
    submission.time_complexity_score,
    submission.space_complexity_score,
    submission.structure_score,
    submission.status,
    submission.mentor_feedback,
  ]);

  const langLabel = CP_LANGUAGES.find((l) => l.id === submission.language)?.label ||
    submission.language;
  const computedTotal = timeScore + spaceScore + structureScore;

  const handleGradeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await gradeCpSubmission({
        submission_id: submission.id,
        time_complexity_score: timeScore,
        space_complexity_score: spaceScore,
        structure_score: structureScore,
        mentor_feedback: feedback,
        status,
      });
      notify(`Saved evaluation (${computedTotal}/30) for @${submission.username}.`);
      onGraded();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not save marks.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className='panel cp-mentor-sub-card'>
      <div className='cp-mentor-sub-head'>
        <div className='contributor-cell'>
          <Avatar username={submission.username} avatarUrl={submission.avatar_url} size='small' />
          <div>
            <strong>
              {submission.problem_code} · {submission.problem_title}
            </strong>
            <div className='sync-note'>
              <Link to={`/contributors/${submission.username}`}>@{submission.username}</Link> ·{' '}
              Week {submission.week_number} · {langLabel} · Updated {formatDate(submission.updated_at)}
            </div>
          </div>
        </div>
        <span className={submissionBadgeClass(submission.status)}>
          {submission.status === 'evaluated'
            ? `Evaluated · ${submission.total_score}/30`
            : STATUS_LABELS[submission.status]}
        </span>
      </div>

      <div className='cp-readonly-meta'>
        <span>
          Time claim:{' '}
          <code>{submission.claimed_time_complexity || 'Not provided'}</code>
        </span>
        <span>
          Space claim:{' '}
          <code>{submission.claimed_space_complexity || 'Not provided'}</code>
        </span>
      </div>

      {submission.approach_notes && (
        <p className='cp-notes-block'>
          <strong>Approach notes:</strong> {submission.approach_notes}
        </p>
      )}

      <div className='cp-mentor-code-split'>
        <div>
          <span className='cp-field-label'>Source code</span>
          <pre className='code-preview cp-code-scroll'>{submission.source_code}</pre>
        </div>
        <div>
          <span className='cp-field-label'>Program / sample output</span>
          <pre className='code-preview cp-code-scroll'>
            {submission.program_output || '(No program output pasted)'}
          </pre>
        </div>
      </div>

      {submission.screenshot_urls.length > 0 && (
        <div className='cp-shots-section'>
          <span className='cp-field-label'>
            Attached screenshots ({submission.screenshot_urls.length})
          </span>
          <div className='cp-shots-grid'>
            {submission.screenshot_urls.map((url, idx) => (
              <div className='cp-shot-card' key={`${url.slice(0, 60)}-${idx}`}>
                <button
                  type='button'
                  className='cp-shot-thumb-btn'
                  onClick={() =>
                    onPreviewZoom(url, `@${submission.username} · ${submission.problem_code} shot #${idx + 1}`)}
                >
                  <img
                    src={resolveCpScreenshotPreviewUrl(url)}
                    alt={`${submission.username} screenshot ${idx + 1}`}
                    referrerPolicy='no-referrer'
                  />
                </button>
                <div className='cp-shot-actions'>
                  <span>Shot #{idx + 1}</span>
                  {url.startsWith('https://') && (
                    <External href={url} className='text-link'>Open</External>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <form className='cp-grade-form' onSubmit={handleGradeSubmit}>
        <div className='cp-grade-selects'>
          <div className='field'>
            <label htmlFor={`time-${submission.id}`}>Time Complexity (0–10)</label>
            <select
              id={`time-${submission.id}`}
              value={String(timeScore)}
              onChange={(e) => setTimeScore(Number(e.target.value))}
              disabled={busy}
            >
              {SCORE_OPTIONS.map((v) => (
                <option key={v} value={String(v)}>{v} / 10</option>
              ))}
            </select>
          </div>
          <div className='field'>
            <label htmlFor={`space-${submission.id}`}>Space Complexity (0–10)</label>
            <select
              id={`space-${submission.id}`}
              value={String(spaceScore)}
              onChange={(e) => setSpaceScore(Number(e.target.value))}
              disabled={busy}
            >
              {SCORE_OPTIONS.map((v) => (
                <option key={v} value={String(v)}>{v} / 10</option>
              ))}
            </select>
          </div>
          <div className='field'>
            <label htmlFor={`struct-${submission.id}`}>Overall Structure (0–10)</label>
            <select
              id={`struct-${submission.id}`}
              value={String(structureScore)}
              onChange={(e) => setStructureScore(Number(e.target.value))}
              disabled={busy}
            >
              {SCORE_OPTIONS.map((v) => (
                <option key={v} value={String(v)}>{v} / 10</option>
              ))}
            </select>
          </div>
          <div className='field'>
            <label htmlFor={`status-${submission.id}`}>Verdict</label>
            <select
              id={`status-${submission.id}`}
              value={status}
              onChange={(e) => setStatus(e.target.value as 'evaluated' | 'needs_revision')}
              disabled={busy}
            >
              <option value='evaluated'>Evaluated (rank in standings)</option>
              <option value='needs_revision'>Needs revision (unlock for edit)</option>
            </select>
          </div>
        </div>

        <div className='cp-grade-bottom'>
          <div className='field cp-grade-feedback-field'>
            <label htmlFor={`fb-${submission.id}`}>Mentor feedback</label>
            <input
              id={`fb-${submission.id}`}
              type='text'
              maxLength={2000}
              placeholder='Complexity notes, edge cases, style suggestions...'
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              disabled={busy}
            />
          </div>
          <div className='cp-grade-total-box'>
            <span className='cp-total-pill'>Total: {computedTotal} / 30</span>
            <button type='submit' className='button primary small-button' disabled={busy}>
              <Award size={15} /> {busy ? 'Saving…' : 'Save evaluation'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

export function CpProblemPage() {
  const { problemId } = useParams();
  const { user, role, data } = useCamp();
  const [copiedSample, setCopiedSample] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; label: string } | null>(null);

  const arenaRead = useCampRead('get_cp_arena', { p_week: null }, true);
  const problem = (arenaRead.data?.problems || []).find((p) => p.id === problemId);
  const mySubmission = problem
    ? (arenaRead.data?.my_submissions || []).find((s) => s.problem_id === problem.id)
    : undefined;
  const isCpMentor = Boolean(
    role === 'admin' ||
      arenaRead.data?.is_cp_mentor ||
      (user && data.mentors.some((m) => m.user_id === user.id && m.domain_id === 'cp-dsa')),
  );

  if (arenaRead.error) {
    return (
      <div className='container page'>
        <ReadError message={arenaRead.error} retry={arenaRead.reload} />
      </div>
    );
  }
  if (arenaRead.loading && !arenaRead.data) return <Loading />;

  if (!problem) {
    return (
      <div className='container page'>
        <Link to='/cp-dsa' className='breadcrumb'>CP &amp; DSA Arena</Link>
        <Empty title='Coding problem not found.'>
          <p>This problem may have been unpublished or the link may have changed.</p>
          <Link to='/cp-dsa' className='button secondary'>Back to problem list</Link>
        </Empty>
      </div>
    );
  }

  return (
    <div className='container page cp-arena-page'>
      <div className='cp-solve-topbar'>
        <Link to='/cp-dsa' className='breadcrumb'>
          CP &amp; DSA Arena / Week {problem.week_number} / {problem.problem_code}
        </Link>
        {isCpMentor && (
          <Link to='/cp-dsa?tab=mentor' className='button secondary small-button'>
            Mentor Studio
          </Link>
        )}
      </div>

      <div className='cp-arena-split'>
        <section className='panel cp-statement-card'>
          <div className='cp-statement-header'>
            <div>
              <div className='cp-statement-badges'>
                <span className='domain-label cp-dsa'>Week {problem.week_number}</span>
                <span className='cp-problem-code'>{problem.problem_code}</span>
                <span className={`cp-diff diff-${problem.difficulty}`}>
                  {CP_DIFFICULTY_LABELS[problem.difficulty]}
                </span>
                {!problem.is_published && (
                  <span className='status status-pending'>Draft (Mentor view)</span>
                )}
              </div>
              <h1>{problem.title}</h1>
            </div>
            <div className='cp-statement-meta'>
              {problem.deadline_at && (
                <span>
                  <Clock size={14} /> Due {formatDate(problem.deadline_at)}
                </span>
              )}
              <span>
                {problem.submission_count ?? 0} submissions · {problem.evaluated_count ?? 0} evaluated
              </span>
            </div>
          </div>

          <div className='cp-statement-body'>
            <p>{problem.statement}</p>

            {problem.input_format && (
              <div className='cp-io-block'>
                <h2>Input format</h2>
                <p>{problem.input_format}</p>
              </div>
            )}

            {problem.output_format && (
              <div className='cp-io-block'>
                <h2>Output format</h2>
                <p>{problem.output_format}</p>
              </div>
            )}

            {problem.constraints_text && (
              <div className='cp-io-block'>
                <h2>Constraints &amp; complexity target</h2>
                <p><code>{problem.constraints_text}</code></p>
              </div>
            )}

            {(problem.sample_input || problem.sample_output) && (
              <div className='cp-samples-grid'>
                <div className='cp-sample-box'>
                  <div className='cp-sample-head'>
                    <strong>Sample Input</strong>
                    {problem.sample_input && (
                      <button
                        type='button'
                        className='text-link'
                        onClick={() => {
                          void navigator.clipboard?.writeText(problem.sample_input);
                          setCopiedSample(true);
                          setTimeout(() => setCopiedSample(false), 1800);
                        }}
                      >
                        {copiedSample ? <Check size={13} /> : <Copy size={13} />}{' '}
                        {copiedSample ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                  <pre>{problem.sample_input || '—'}</pre>
                </div>
                <div className='cp-sample-box'>
                  <div className='cp-sample-head'>
                    <strong>Sample Output</strong>
                  </div>
                  <pre>{problem.sample_output || '—'}</pre>
                </div>
              </div>
            )}

            {problem.additional_requirements && (
              <div className='notice cp-additional-req'>
                <strong>Additional Mentor Requirements:</strong> {problem.additional_requirements}
              </div>
            )}
          </div>
        </section>

        <CpSubmissionEditor
          problem={problem}
          existing={mySubmission}
          onSaved={() => arenaRead.reload()}
          onPreviewZoom={(url, label) => setLightbox({ url, label })}
        />
      </div>

      {lightbox && (
        <Modal
          title={lightbox.label}
          className='cp-lightbox-modal'
          onClose={() => setLightbox(null)}
        >
          <div className='cp-lightbox-body'>
            <img
              src={resolveCpScreenshotPreviewUrl(lightbox.url)}
              alt={lightbox.label}
              referrerPolicy='no-referrer'
            />
            {lightbox.url.startsWith('https://') && (
              <div className='cp-lightbox-footer'>
                <External href={lightbox.url} className='button secondary small-button'>
                  Open original image
                </External>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function CpArena() {
  const { user, role, data, notify, importCpProblem, saveCpProblem, deleteCpProblem } = useCamp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedWeek, setSelectedWeek] = useState<number | null>(() => {
    const raw = searchParams.get('week');
    return raw && Number.isInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : null;
  });
  const [lightbox, setLightbox] = useState<{ url: string; label: string } | null>(null);

  const [problemDraft, setProblemDraft] = useState<CpProblemInput>(problemDefaultDraft);
  const [importPlatform, setImportPlatform] = useState<CpImportPlatform>('auto');
  const [importRef, setImportRef] = useState('');
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    url: string;
    message: string;
    isWarning: boolean;
  } | null>(null);
  const [problemBusy, setProblemBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'submitted' | 'needs_revision' | 'evaluated'>('all');
  const [problemFilter, setProblemFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [reviewingSubmissionId, setReviewingSubmissionId] = useState<string>('');

  const arenaRead = useCampRead(
    'get_cp_arena',
    { p_week: selectedWeek },
    true,
  );

  const isCpMentor = Boolean(
    role === 'admin' ||
      arenaRead.data?.is_cp_mentor ||
      (user && data.mentors.some((m) => m.user_id === user.id && m.domain_id === 'cp-dsa')),
  );

  const rawTab = searchParams.get('tab');
  const activeTab: ArenaTab = rawTab === 'standings'
    ? 'standings'
    : rawTab === 'mentor' && isCpMentor
    ? 'mentor'
    : rawTab === 'evaluator' && isCpMentor
    ? 'evaluator'
    : 'problems';

  const mentorRead = useCampRead(
    'get_cp_mentor_queue',
    {},
    Boolean(user) && isCpMentor,
  );

  const problems = arenaRead.data?.problems || [];
  const mySubmissions = arenaRead.data?.my_submissions || [];
  const standings = arenaRead.data?.standings || [];

  const availableWeeks = useMemo(() => {
    const weeks = new Set<number>([1, 2, 3]);
    for (const p of problems) weeks.add(p.week_number);
    for (const p of mentorRead.data?.problems || []) weeks.add(p.week_number);
    return [...weeks].sort((a, b) => a - b);
  }, [problems, mentorRead.data?.problems]);

  const setTab = (nextTab: ArenaTab) => {
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'problems') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const setWeekFilter = (week: number | null) => {
    setSelectedWeek(week);
    const next = new URLSearchParams(searchParams);
    if (week === null) next.delete('week');
    else next.set('week', String(week));
    setSearchParams(next, { replace: true });
  };

  const handleImportExternal = async () => {
    setImportNotice(null);
    setImporting(true);
    try {
      const imported: CpImportedProblem = await importCpProblem(importPlatform, importRef);
      setProblemDraft((prev) => ({
        ...prev,
        problem_code: imported.problem_code || prev.problem_code,
        title: imported.title || prev.title,
        difficulty: imported.difficulty || prev.difficulty,
        statement: imported.statement || prev.statement,
        input_format: imported.input_format ?? '',
        output_format: imported.output_format ?? '',
        constraints_text: imported.constraints_text || '',
        sample_input: imported.sample_input || '',
        sample_output: imported.sample_output || '',
      }));
      if (imported.warning) {
        setImportNotice({
          url: imported.source_url,
          message: imported.warning,
          isWarning: true,
        });
        notify(`Imported ${imported.problem_code} metadata — check the form notice.`);
      } else {
        setImportNotice({
          url: imported.source_url,
          message: `Fetched "${imported.title}" (${imported.problem_code}) cleanly. Review fields or add requirements below.`,
          isWarning: false,
        });
        notify(`Fetched ${imported.problem_code} (${imported.title}) statement.`);
      }
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'Could not fetch problem.';
      setImportNotice({ url: '', message: msg, isWarning: true });
      notify(msg);
    } finally {
      setImporting(false);
    }
  };

  const handleSaveProblem = async (event: FormEvent) => {
    event.preventDefault();
    setProblemBusy(true);
    try {
      await saveCpProblem({
        ...problemDraft,
        deadline_at: problemDraft.deadline_at ? problemDraft.deadline_at : null,
      });
      notify(
        problemDraft.id
          ? `Updated problem ${problemDraft.problem_code}.`
          : `Published problem ${problemDraft.problem_code}.`,
      );
      setProblemDraft(problemDefaultDraft());
      mentorRead.reload();
      arenaRead.reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not save coding problem.');
    } finally {
      setProblemBusy(false);
    }
  };

  const handleDeleteProblem = async (problem: CpProblem) => {
    try {
      await deleteCpProblem(problem.id);
      setConfirmDeleteId('');
      if (problemDraft.id === problem.id) setProblemDraft(problemDefaultDraft());
      notify(`Deleted problem ${problem.problem_code}.`);
      mentorRead.reload();
      arenaRead.reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not delete coding problem.');
    }
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredProblems = normalizedSearch
    ? problems.filter(
      (prob) =>
        prob.problem_code.toLowerCase().includes(normalizedSearch) ||
        prob.title.toLowerCase().includes(normalizedSearch),
    )
    : problems;

  const mentorAllProblems = mentorRead.data?.problems || problems;
  const weekScopedMentorProblems = mentorAllProblems.filter(
    (p) => selectedWeek === null || p.week_number === selectedWeek,
  );
  const filteredMentorProblems = normalizedSearch
    ? weekScopedMentorProblems.filter(
      (p) =>
        p.problem_code.toLowerCase().includes(normalizedSearch) ||
        p.title.toLowerCase().includes(normalizedSearch),
    )
    : weekScopedMentorProblems;

  const mentorSubmissions = mentorRead.data?.submissions || [];
  const filteredMentorSubmissions = mentorSubmissions.filter((sub) =>
    (selectedWeek === null || sub.week_number === selectedWeek) &&
    (statusFilter === 'all' || sub.status === statusFilter) &&
    (problemFilter === 'all' || sub.problem_id === problemFilter) &&
    (!normalizedSearch ||
      sub.username.toLowerCase().includes(normalizedSearch) ||
      (sub.display_name || '').toLowerCase().includes(normalizedSearch) ||
      sub.problem_code.toLowerCase().includes(normalizedSearch) ||
      sub.problem_title.toLowerCase().includes(normalizedSearch))
  );
  const reviewingSubmission = mentorSubmissions.find((s) => s.id === reviewingSubmissionId) || null;

  return (
    <div className='container page cp-arena-page'>
      <PageHeading
        eyebrow='Algorithm Bastion · No GitHub PRs required'
        title='CP & DSA Coding Arena.'
        description='Read weekly algorithmic challenges and submit your source code, output, complexity breakdown, and supporting screenshots directly here. Mentors evaluate Time Complexity (10), Space Complexity (10), and Overall Structure (10).'
      >
        <div className='cp-arena-rubric-pill'>
          <PixelItem name='sword' size={28} />
          <div>
            <strong>30 marks / problem</strong>
            <span>Time 10 · Space 10 · Structure 10</span>
          </div>
        </div>
      </PageHeading>

      <div className='cp-arena-toolbar'>
        <div className='view-toggle' role='tablist' aria-label='CP and DSA Arena views'>
          <button
            type='button'
            role='tab'
            aria-selected={activeTab === 'problems'}
            className={activeTab === 'problems' ? 'active' : ''}
            onClick={() => setTab('problems')}
          >
            Problems ({problems.length})
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={activeTab === 'standings'}
            className={activeTab === 'standings' ? 'active' : ''}
            onClick={() => setTab('standings')}
          >
            Standings ({standings.length})
          </button>
          {isCpMentor && (
            <>
              <button
                type='button'
                role='tab'
                aria-selected={activeTab === 'mentor'}
                className={activeTab === 'mentor' ? 'active' : ''}
                onClick={() => setTab('mentor')}
              >
                Mentor Studio
              </button>
              <button
                type='button'
                role='tab'
                aria-selected={activeTab === 'evaluator'}
                className={activeTab === 'evaluator' ? 'active' : ''}
                onClick={() => setTab('evaluator')}
              >
                Evaluator ({mentorSubmissions.length})
              </button>
            </>
          )}
        </div>
      </div>

      {activeTab !== 'evaluator' && (
        <div className='cp-arena-subtoolbar' aria-label='Week filter and search'>
          <div className='board-filters' aria-label='Filter problems by week'>
            <button
              type='button'
              className={selectedWeek === null ? 'selected' : ''}
              onClick={() => {
                setWeekFilter(null);
                setProblemFilter('all');
              }}
            >
              All weeks
            </button>
            {availableWeeks.map((week) => (
              <button
                type='button'
                key={week}
                className={selectedWeek === week ? 'selected' : ''}
                onClick={() => {
                  setWeekFilter(week);
                  setProblemFilter('all');
                }}
              >
                Week {week}
              </button>
            ))}
          </div>

          <div className='cp-search-box'>
            <Search size={15} aria-hidden='true' />
            <input
              type='search'
              aria-label={
                activeTab === 'standings'
                  ? 'Search participants'
                  : activeTab === 'mentor'
                  ? 'Search mentor problems'
                  : 'Search problems'
              }
              placeholder={
                activeTab === 'standings'
                  ? 'Search participant name or @username...'
                  : activeTab === 'mentor'
                  ? 'Search problem code or title...'
                  : 'Search by problem code or title...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type='button'
                className='icon-button cp-search-clear'
                aria-label='Clear search'
                onClick={() => setSearchQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {arenaRead.error && <ReadError message={arenaRead.error} retry={arenaRead.reload} />}
      {arenaRead.loading && !arenaRead.data && <Loading />}

      {!arenaRead.loading && activeTab === 'problems' && (
        <>
          {filteredProblems.length === 0
            ? (
              <div className='panel'>
                <Empty
                  title={
                    normalizedSearch
                      ? 'No coding problems match your search.'
                      : 'No coding problems published for this week yet.'
                  }
                >
                  <p>
                    {normalizedSearch
                      ? 'Try another keyword, week tab, or clear your search filter.'
                      : 'Check back shortly or switch back to All weeks.'}{' '}
                    {(normalizedSearch || selectedWeek !== null) && (
                      <button
                        type='button'
                        className='text-link'
                        onClick={() => {
                          setSearchQuery('');
                          setWeekFilter(null);
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                    {isCpMentor && !normalizedSearch && (
                      <>
                        {' · '}
                        <button type='button' className='text-link' onClick={() => setTab('mentor')}>
                          Publish a problem in Mentor Studio
                        </button>
                      </>
                    )}
                  </p>
                </Empty>
              </div>
            )
            : (
              <section className='panel cp-problem-list-panel'>
                <div className='panel-title'>
                  <div>
                    <h2>
                      {selectedWeek ? `Week ${selectedWeek} problem statements` : 'Problem statements'}
                    </h2>
                    <p className='sync-note'>
                      Click <strong>Solve</strong> on any problem to open its full statement and
                      submission studio in a new tab. Showing {filteredProblems.length} of{' '}
                      {problems.length}.
                    </p>
                  </div>
                </div>
                <div className='table-scroll'>
                  <table className='data-table cp-problem-table'>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Problem title</th>
                        <th>Week</th>
                        <th>Difficulty</th>
                        <th>Submissions</th>
                        <th>Your status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProblems.map((prob) => {
                        const sub = mySubmissions.find((s) => s.problem_id === prob.id);
                        const actionLabel = sub?.status === 'evaluated'
                          ? 'View result'
                          : sub
                          ? 'Edit solution'
                          : 'Solve';
                        return (
                          <tr key={prob.id}>
                            <td>
                              <span className='cp-problem-code'>{prob.problem_code}</span>
                            </td>
                            <td>
                              <Link
                                to={`/cp-dsa/${prob.id}`}
                                target='_blank'
                                rel='noopener noreferrer'
                                className='cp-ps-title-link'
                              >
                                <strong>{prob.title}</strong>
                              </Link>
                              {!prob.is_published && (
                                <span className='status status-pending' style={{ marginLeft: '0.5rem' }}>
                                  Draft
                                </span>
                              )}
                            </td>
                            <td>Week {prob.week_number}</td>
                            <td>
                              <span className={`cp-diff diff-${prob.difficulty}`}>
                                {CP_DIFFICULTY_LABELS[prob.difficulty]}
                              </span>
                            </td>
                            <td>
                              {prob.submission_count ?? 0} sent · {prob.evaluated_count ?? 0} graded
                            </td>
                            <td>
                              {sub
                                ? (
                                  <span className={submissionBadgeClass(sub.status)}>
                                    {sub.status === 'evaluated'
                                      ? `Evaluated · ${sub.total_score}/30`
                                      : STATUS_LABELS[sub.status]}
                                  </span>
                                )
                                : <span className='sync-note'>Not attempted</span>}
                            </td>
                            <td>
                              <Link
                                to={`/cp-dsa/${prob.id}`}
                                target='_blank'
                                rel='noopener noreferrer'
                                className='button primary small-button'
                                aria-label={`${actionLabel} ${prob.problem_code} ${prob.title}`}
                              >
                                {actionLabel} <ExternalLink size={14} />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
        </>
      )}

      {!arenaRead.loading && activeTab === 'standings' && (
        <CpStandingsTable
          problems={problems}
          standings={standings}
          selectedWeek={selectedWeek}
          searchQuery={searchQuery}
          onClearFilters={() => {
            setSearchQuery('');
            setWeekFilter(null);
          }}
        />
      )}

      {activeTab === 'mentor' && isCpMentor && (
        <div className='cp-mentor-studio'>
          {mentorRead.error && <ReadError message={mentorRead.error} retry={mentorRead.reload} />}

          <div className='cp-mentor-top-grid'>
            <section className='panel'>
              <div className='panel-title'>
                <h2>
                  {problemDraft.id
                    ? `Edit problem ${problemDraft.problem_code}`
                    : 'Create coding problem'}
                </h2>
                <button
                  type='button'
                  className='button secondary small-button'
                  onClick={() => mentorRead.reload()}
                >
                  <RefreshCw size={14} /> Refresh queue
                </button>
              </div>
              <div className='cp-importer-box'>
                <div className='cp-importer-head'>
                  <strong>Import by LeetCode / Codeforces #</strong>
                  <p className='cp-importer-note'>
                    Enter a number like <code>1</code>, slug <code>two-sum</code>, or Codeforces code like{' '}
                    <code>4A</code> / <code>1999A</code> (or paste a problem URL).
                  </p>
                </div>
                <div className='cp-importer-row'>
                  <div className='field'>
                    <label htmlFor='cp-import-platform'>Platform</label>
                    <select
                      id='cp-import-platform'
                      value={importPlatform}
                      onChange={(e) => setImportPlatform(e.target.value as CpImportPlatform)}
                      disabled={importing || problemBusy}
                    >
                      <option value='auto'>Auto-detect</option>
                      <option value='leetcode'>LeetCode</option>
                      <option value='codeforces'>Codeforces</option>
                    </select>
                  </div>
                  <div className='field cp-importer-ref-field'>
                    <label htmlFor='cp-import-ref'>Problem # / code / URL</label>
                    <input
                      id='cp-import-ref'
                      type='text'
                      placeholder='e.g. 1, two-sum, 1999A, or problem URL'
                      value={importRef}
                      onChange={(e) => setImportRef(e.target.value)}
                      disabled={importing || problemBusy}
                    />
                  </div>
                  <button
                    type='button'
                    className='button secondary small-button cp-importer-btn'
                    disabled={importing || problemBusy || !importRef.trim()}
                    onClick={() => void handleImportExternal()}
                  >
                    {importing ? 'Fetching…' : 'Fetch statement'}
                  </button>
                </div>
                {importNotice && (
                  <div className={`notice ${importNotice.isWarning ? 'cp-feedback-warning' : ''}`}>
                    <span>{importNotice.message}</span>{' '}
                    {importNotice.url && (
                      <External href={importNotice.url} className='text-link'>
                        Open original problem
                      </External>
                    )}
                  </div>
                )}
              </div>
              <form className='form-grid' onSubmit={handleSaveProblem}>
                <div className='cp-editor-meta-grid'>
                  <div className='field'>
                    <label htmlFor='cp-mentor-week'>Week</label>
                    <input
                      id='cp-mentor-week'
                      type='number'
                      min={1}
                      max={10}
                      required
                      value={problemDraft.week_number}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, week_number: Number(e.target.value) || 1 }))}
                    />
                  </div>
                  <div className='field'>
                    <label htmlFor='cp-mentor-code'>Problem code</label>
                    <input
                      id='cp-mentor-code'
                      type='text'
                      required
                      maxLength={24}
                      placeholder='e.g. W1-C'
                      value={problemDraft.problem_code}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, problem_code: e.target.value }))}
                    />
                  </div>
                  <div className='field'>
                    <label htmlFor='cp-mentor-difficulty'>Difficulty</label>
                    <select
                      id='cp-mentor-difficulty'
                      value={problemDraft.difficulty}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, difficulty: e.target.value as CpDifficulty }))}
                    >
                      <option value='easy'>Easy</option>
                      <option value='medium'>Medium</option>
                      <option value='hard'>Hard</option>
                    </select>
                  </div>
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-title'>Problem title</label>
                  <input
                    id='cp-mentor-title'
                    type='text'
                    required
                    maxLength={140}
                    placeholder='e.g. Sliding Window Median Queries'
                    value={problemDraft.title}
                    onChange={(e) => setProblemDraft((d) => ({ ...d, title: e.target.value }))}
                  />
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-statement'>Problem statement</label>
                  <textarea
                    id='cp-mentor-statement'
                    rows={4}
                    required
                    maxLength={12000}
                    placeholder='Describe the algorithmic problem clearly...'
                    value={problemDraft.statement}
                    onChange={(e) => setProblemDraft((d) => ({ ...d, statement: e.target.value }))}
                  />
                </div>

                <div className='cp-samples-grid'>
                  <div className='field'>
                    <label htmlFor='cp-mentor-input-format'>Input format</label>
                    <textarea
                      id='cp-mentor-input-format'
                      rows={2}
                      maxLength={3000}
                      value={problemDraft.input_format || ''}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, input_format: e.target.value }))}
                    />
                  </div>
                  <div className='field'>
                    <label htmlFor='cp-mentor-output-format'>Output format</label>
                    <textarea
                      id='cp-mentor-output-format'
                      rows={2}
                      maxLength={3000}
                      value={problemDraft.output_format || ''}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, output_format: e.target.value }))}
                    />
                  </div>
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-constraints'>Constraints & expected complexity</label>
                  <input
                    id='cp-mentor-constraints'
                    type='text'
                    maxLength={2000}
                    placeholder='e.g. n <= 200000, target O(n log n)'
                    value={problemDraft.constraints_text || ''}
                    onChange={(e) =>
                      setProblemDraft((d) => ({ ...d, constraints_text: e.target.value }))}
                  />
                </div>

                <div className='cp-samples-grid'>
                  <div className='field'>
                    <label htmlFor='cp-mentor-sample-input'>Sample input</label>
                    <textarea
                      id='cp-mentor-sample-input'
                      className='code-editor'
                      rows={3}
                      maxLength={4000}
                      value={problemDraft.sample_input || ''}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, sample_input: e.target.value }))}
                    />
                  </div>
                  <div className='field'>
                    <label htmlFor='cp-mentor-sample-output'>Sample output</label>
                    <textarea
                      id='cp-mentor-sample-output'
                      className='code-editor'
                      rows={3}
                      maxLength={4000}
                      value={problemDraft.sample_output || ''}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, sample_output: e.target.value }))}
                    />
                  </div>
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-additional-req'>
                    Additional requirements (screenshots, complexity proof, edge cases)
                  </label>
                  <textarea
                    id='cp-mentor-additional-req'
                    rows={2}
                    maxLength={3000}
                    value={problemDraft.additional_requirements || ''}
                    onChange={(e) =>
                      setProblemDraft((d) => ({ ...d, additional_requirements: e.target.value }))}
                  />
                </div>

                <div className='cp-mentor-publish-row'>
                  <div className='field'>
                    <label htmlFor='cp-mentor-deadline'>Deadline (optional)</label>
                    <input
                      id='cp-mentor-deadline'
                      type='datetime-local'
                      value={problemDraft.deadline_at || ''}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, deadline_at: e.target.value }))}
                    />
                  </div>
                  <label className='cp-checkbox-label' htmlFor='cp-mentor-published'>
                    <input
                      id='cp-mentor-published'
                      type='checkbox'
                      checked={problemDraft.is_published !== false}
                      onChange={(e) =>
                        setProblemDraft((d) => ({ ...d, is_published: e.target.checked }))}
                    />
                    Published to participants
                  </label>
                </div>

                <div className='admin-announcement-submit'>
                  <button type='submit' className='button primary' disabled={problemBusy}>
                    <Plus size={16} />
                    {problemBusy
                      ? 'Saving…'
                      : problemDraft.id
                      ? 'Save problem changes'
                      : 'Publish problem'}
                  </button>
                  {problemDraft.id && (
                    <button
                      type='button'
                      className='button secondary'
                      onClick={() => setProblemDraft(problemDefaultDraft())}
                    >
                      Cancel edit
                    </button>
                  )}
                </div>
              </form>
            </section>

            <section className='panel cp-mentor-problems-card'>
              <div className='panel-title'>
                <h2>Published & draft problems ({filteredMentorProblems.length})</h2>
              </div>
              <div className='admin-announcement-list cp-mentor-problems-scroll'>
                {filteredMentorProblems.length === 0
                  ? (
                    <p className='sync-note'>
                      No problems match the current week/search filter.
                    </p>
                  )
                  : filteredMentorProblems.map((prob) => (
                  <div className='admin-announcement-item' key={prob.id}>
                    <div className='admin-announcement-meta'>
                      <span className='cp-problem-code'>{prob.problem_code}</span>
                      <span className='domain-label cp-dsa'>Week {prob.week_number}</span>
                      <span className={`cp-diff diff-${prob.difficulty}`}>
                        {CP_DIFFICULTY_LABELS[prob.difficulty]}
                      </span>
                      {!prob.is_published && <span className='status status-pending'>Draft</span>}
                    </div>
                    <strong>{prob.title}</strong>
                    <p>
                      {prob.submission_count ?? 0} submissions · {prob.evaluated_count ?? 0} evaluated
                    </p>
                    <div className='admin-announcement-actions'>
                      <button
                        type='button'
                        className='button secondary small-button'
                        onClick={() => {
                          setProblemDraft({
                            id: prob.id,
                            week_number: prob.week_number,
                            problem_code: prob.problem_code,
                            title: prob.title,
                            difficulty: prob.difficulty,
                            statement: prob.statement,
                            input_format: prob.input_format,
                            output_format: prob.output_format,
                            constraints_text: prob.constraints_text,
                            sample_input: prob.sample_input,
                            sample_output: prob.sample_output,
                            additional_requirements: prob.additional_requirements,
                            deadline_at: toDatetimeLocalValue(prob.deadline_at),
                            is_published: prob.is_published,
                          });
                        }}
                      >
                        <Pencil size={14} /> Edit
                      </button>
                      {confirmDeleteId === prob.id
                        ? (
                          <>
                            <button
                              type='button'
                              className='button danger-button small-button'
                              onClick={() => void handleDeleteProblem(prob)}
                            >
                              <Trash2 size={14} /> Confirm delete
                            </button>
                            <button
                              type='button'
                              className='button secondary small-button'
                              onClick={() => setConfirmDeleteId('')}
                            >
                              Cancel
                            </button>
                          </>
                        )
                        : (
                          <button
                            type='button'
                            className='button danger-button small-button'
                            onClick={() => setConfirmDeleteId(prob.id)}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'evaluator' && isCpMentor && (
        <section className='panel cp-mentor-queue-section'>
          <div className='panel-title'>
            <div>
              <h2>Submission evaluation queue ({filteredMentorSubmissions.length})</h2>
              <p className='sync-note'>
                Grade each submission on Time Complexity (0–10), Space Complexity (0–10), and Overall
                Structure (0–10).
              </p>
            </div>
            <button
              type='button'
              className='button secondary small-button'
              onClick={() => mentorRead.reload()}
            >
              <RefreshCw size={14} /> Refresh queue
            </button>
          </div>

          <div className='cp-evaluator-toolbar'>
            <div className='cp-search-box'>
              <Search size={15} aria-hidden='true' />
              <input
                type='search'
                aria-label='Search evaluator submissions'
                placeholder='Search by @username, problem code, or title...'
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type='button'
                  className='icon-button cp-search-clear'
                  aria-label='Clear search'
                  onClick={() => setSearchQuery('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className='cp-queue-filters'>
              <label htmlFor='cp-eval-week' className='sr-only'>Filter evaluator by week</label>
              <select
                id='cp-eval-week'
                value={selectedWeek === null ? 'all' : String(selectedWeek)}
                onChange={(e) => {
                  const val = e.target.value;
                  setWeekFilter(val === 'all' ? null : Number(val));
                  setProblemFilter('all');
                }}
              >
                <option value='all'>All weeks</option>
                {availableWeeks.map((week) => (
                  <option key={week} value={String(week)}>Week {week}</option>
                ))}
              </select>

              <label htmlFor='cp-queue-status' className='sr-only'>Filter submissions by status</label>
              <select
                id='cp-queue-status'
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'submitted' | 'needs_revision' | 'evaluated')}
              >
                <option value='all'>All statuses</option>
                <option value='submitted'>Awaiting review</option>
                <option value='needs_revision'>Needs revision</option>
                <option value='evaluated'>Evaluated</option>
              </select>

              <label htmlFor='cp-queue-problem' className='sr-only'>Filter submissions by problem</label>
              <select
                id='cp-queue-problem'
                value={problemFilter}
                onChange={(e) => setProblemFilter(e.target.value)}
              >
                <option value='all'>All problems</option>
                {weekScopedMentorProblems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.problem_code} · {p.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {mentorRead.error && <ReadError message={mentorRead.error} retry={mentorRead.reload} />}
          {mentorRead.loading && !mentorRead.data
            ? <Loading />
            : filteredMentorSubmissions.length === 0
            ? (
              <Empty title='No matching submissions in queue.'>
                <p>Solutions submitted by participants appear here immediately.</p>
                {(searchQuery || selectedWeek !== null || statusFilter !== 'all' || problemFilter !== 'all') && (
                  <button
                    type='button'
                    className='button secondary'
                    onClick={() => {
                      setSearchQuery('');
                      setWeekFilter(null);
                      setStatusFilter('all');
                      setProblemFilter('all');
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </Empty>
            )
            : (
              <div className='table-scroll'>
                <table className='data-table cp-queue-table'>
                  <thead>
                    <tr>
                      <th>Problem</th>
                      <th>Participant</th>
                      <th>Language</th>
                      <th>Shots</th>
                      <th>Updated</th>
                      <th>Status</th>
                      <th>Marks</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMentorSubmissions.map((sub) => {
                      const langLabel = CP_LANGUAGES.find((l) => l.id === sub.language)?.label ||
                        sub.language;
                      const actionLabel = sub.status === 'evaluated' ? 'Update marks' : 'Evaluate';
                      return (
                        <tr key={sub.id}>
                          <td>
                            <span className='cp-problem-code'>{sub.problem_code}</span>{' '}
                            <strong style={{ marginLeft: '6px' }}>{sub.problem_title}</strong>
                          </td>
                          <td>
                            <Link to={`/contributors/${sub.username}`} className='contributor-cell'>
                              <Avatar
                                username={sub.username}
                                avatarUrl={sub.avatar_url}
                                size='small'
                              />
                              <span>@{sub.username}</span>
                            </Link>
                          </td>
                          <td>{langLabel}</td>
                          <td>
                            {sub.screenshot_urls.length > 0
                              ? `${sub.screenshot_urls.length}`
                              : '—'}
                          </td>
                          <td>{formatDate(sub.updated_at)}</td>
                          <td>
                            <span className={submissionBadgeClass(sub.status)}>
                              {sub.status === 'evaluated' ? 'Evaluated' : STATUS_LABELS[sub.status]}
                            </span>
                          </td>
                          <td className='cp-cell-score'>
                            {sub.status === 'evaluated' ? `${sub.total_score} / 30` : '—'}
                          </td>
                          <td>
                            <button
                              type='button'
                              className='button primary small-button'
                              aria-label={`${actionLabel} ${sub.problem_code} for @${sub.username}`}
                              onClick={() => setReviewingSubmissionId(sub.id)}
                            >
                              <Award size={14} /> {actionLabel}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
        </section>
      )}

      {reviewingSubmission && (
        <Modal
          title={`Evaluate ${reviewingSubmission.problem_code} · @${reviewingSubmission.username}`}
          className='cp-review-modal'
          onClose={() => setReviewingSubmissionId('')}
        >
          <CpMentorSubmissionCard
            submission={reviewingSubmission}
            onGraded={() => {
              setReviewingSubmissionId('');
              mentorRead.reload();
              arenaRead.reload();
            }}
            onPreviewZoom={(url, label) => setLightbox({ url, label })}
          />
        </Modal>
      )}

      {lightbox && (
        <Modal
          title={lightbox.label}
          className='cp-lightbox-modal'
          onClose={() => setLightbox(null)}
        >
          <div className='cp-lightbox-body'>
            <img
              src={resolveCpScreenshotPreviewUrl(lightbox.url)}
              alt={lightbox.label}
              referrerPolicy='no-referrer'
            />
            {lightbox.url.startsWith('https://') && (
              <div className='cp-lightbox-footer'>
                <External href={lightbox.url} className='button secondary small-button'>
                  Open original image
                </External>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
