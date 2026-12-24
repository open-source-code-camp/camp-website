import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FlaskConical,
  Github,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pickaxe,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Trophy,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { useCamp } from '../context/CampContext';
import { useCampRead } from '../lib/use-camp-read';
import { CP_LANGUAGE_FILES, isStarterTemplate } from '../lib/cp-templates';
import { VsCodeEditor } from '../components/VsCodeEditor';
import {
  CP_DIFFICULTY_LABELS,
  CP_EDITORIAL_KIND_LABELS,
  CP_JUDGE_VERDICT_LABELS,
  CP_LANGUAGES,
  CP_WEEK1_TOPICS,
  formatDate,
  normalizeTopicTags,
  resolveCpEditorialEmbedUrl,
} from '../lib/rules';
import { PixelItem } from '../components/PixelItem';
import { Avatar, Empty, External, Loading, Modal, PageHeading, ReadError } from '../components/UI';
import type {
  CpDifficulty,
  CpEditorialKind,
  CpEditorialResource,
  CpEditorialResourceInput,
  CpImportedProblem,
  CpImportPlatform,
  CpJudgeVerdict,
  CpLanguage,
  CpMentorSubmission,
  CpProblem,
  CpProblemInput,
  CpSampleRunResult,
  CpStandingRow,
  CpSubmission,
  CpTestCase,
} from '../types';

type ArenaTab = 'problems' | 'editorials' | 'standings' | 'mentor' | 'create' | 'evaluator';
type StatementTab = 'statement' | 'editorial';
type JudgeFilter = 'all' | 'accepted' | 'failed' | 'pending';

const SCORE_OPTIONS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const FAILED_VERDICTS = new Set<CpJudgeVerdict>([
  'wrong_answer',
  'tle',
  'mle',
  'runtime_error',
  'compile_error',
]);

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

function judgeBadgeClass(verdict?: CpJudgeVerdict) {
  if (verdict === 'accepted') return 'cp-judge-pill verdict-ac';
  if (verdict === 'pending' || verdict === 'running') return 'cp-judge-pill verdict-pending';
  if (!verdict || verdict === 'no_tests') return 'cp-judge-pill verdict-muted';
  return 'cp-judge-pill verdict-fail';
}

function formatJudgeSummary(
  verdict?: CpJudgeVerdict,
  passed = 0,
  total = 0,
  runtimeMs: number | null = null,
) {
  if (!verdict) return 'Pending';
  const label = CP_JUDGE_VERDICT_LABELS[verdict] || verdict;
  if (verdict === 'pending' || verdict === 'running' || verdict === 'no_tests') return label;
  const counts = total > 0 ? ` · ${passed}/${total}` : '';
  const timePart = typeof runtimeMs === 'number' ? ` · ${runtimeMs} ms` : '';
  return `${label}${counts}${timePart}`;
}

function problemDefaultDraft(): CpProblemInput {
  return {
    id: null,
    week_number: 1,
    problem_code: '',
    title: '',
    difficulty: 'easy',
    topic_tags: [],
    statement: '',
    input_format: '',
    output_format: '',
    constraints_text: '',
    sample_input: '',
    sample_output: '',
    additional_requirements: '',
    deadline_at: '',
    is_published: true,
    editorial_md: '',
    editorial_published: false,
    editorial_unlock_at: '',
    test_cases: [
      {
        ordinal: 1,
        stdin: '',
        expected_output: '',
        is_hidden: false,
        time_limit_ms: 2000,
        memory_limit_mb: 256,
      },
      {
        ordinal: 2,
        stdin: '',
        expected_output: '',
        is_hidden: true,
        time_limit_ms: 2000,
        memory_limit_mb: 256,
      },
    ],
  };
}

function toDatetimeLocalValue(iso: string | null | undefined) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function editorialDefaultDraft(): CpEditorialResourceInput {
  return {
    id: null,
    week_number: 1,
    title: '',
    description: '',
    resource_kind: 'pdf',
    resource_url: '',
    file_name: '',
    is_published: true,
    unlock_at: '',
  };
}

function CpEditorialResourceCard({
  item,
  isMentor = false,
  onEdit,
  onDelete,
  confirmDeleteId = '',
  setConfirmDeleteId,
}: {
  item: CpEditorialResource;
  isMentor?: boolean;
  onEdit?: (item: CpEditorialResource) => void;
  onDelete?: (item: CpEditorialResource) => void;
  confirmDeleteId?: string;
  setConfirmDeleteId?: (id: string) => void;
}) {
  const [showPreview, setShowPreview] = useState(false);
  const unlocked = Boolean(item.is_unlocked);
  const canOpen = (unlocked || isMentor) && Boolean(item.resource_url);
  const embedUrl = canOpen ? resolveCpEditorialEmbedUrl(item.resource_url) : '';
  const kindLabel = CP_EDITORIAL_KIND_LABELS[item.resource_kind] || 'Resource';

  return (
    <article className='cp-editorial-card'>
      <div className='cp-editorial-card-head'>
        <div className='admin-announcement-meta'>
          <span className='domain-label cp-dsa'>Week {item.week_number}</span>
          <span className='cp-problem-code'>{kindLabel}</span>
          {unlocked
            ? (
              <span className='cp-topic-pill cp-editorial-badge'>
                <Unlock size={12} /> Available
              </span>
            )
            : (
              <span className='status status-pending'>
                <Lock size={12} />{' '}
                {item.unlock_at ? `Unlocks ${formatDate(item.unlock_at)}` : 'Scheduled'}
              </span>
            )}
          {!item.is_published && <span className='status status-pending'>Draft</span>}
        </div>

        {(onEdit || onDelete) && (
          <div className='cp-bank-card-actions'>
            {onEdit && (
              <button
                type='button'
                className='button secondary small-button'
                onClick={() => onEdit(item)}
              >
                <Pencil size={14} /> Edit
              </button>
            )}
            {onDelete && setConfirmDeleteId && (
              confirmDeleteId === item.id
                ? (
                  <>
                    <button
                      type='button'
                      className='button danger-button small-button'
                      onClick={() => onDelete(item)}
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
                    onClick={() => setConfirmDeleteId(item.id)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                )
            )}
          </div>
        )}
      </div>

      <h3 className='cp-editorial-card-title'>{item.title}</h3>
      {item.description && <p className='cp-editorial-card-desc'>{item.description}</p>}

      <div className='cp-editorial-card-meta'>
        {item.file_name && (
          <span className='cp-topic-pill'>
            <FileText size={12} /> {item.file_name}
          </span>
        )}
        {item.author_username && <span>Shared by @{item.author_username}</span>}
        <span>Updated {formatDate(item.updated_at)}</span>
      </div>

      {!unlocked && !isMentor
        ? (
          <div className='notice cp-feedback-warning'>
            {item.unlock_at
              ? `Mentors unlock this Week ${item.week_number} PDF / Doc after ${formatDate(item.unlock_at)}.`
              : `This Week ${item.week_number} editorial PDF / Doc is queued for end-of-week release.`}
          </div>
        )
        : (
          canOpen && (
            <div className='cp-editorial-card-actions'>
              <External href={item.resource_url} className='button primary small-button'>
                <ExternalLink size={14} /> Open {item.resource_kind === 'pdf' ? 'PDF' : 'Doc'}
              </External>
              {embedUrl && (
                <button
                  type='button'
                  className='button secondary small-button'
                  onClick={() => setShowPreview((v) => !v)}
                >
                  <Eye size={14} /> {showPreview ? 'Hide preview' : 'Preview PDF / Doc'}
                </button>
              )}
            </div>
          )
        )}

      {showPreview && embedUrl && (
        <div className='cp-editorial-preview-wrap'>
          <iframe
            className='cp-editorial-iframe'
            src={embedUrl}
            title={item.title}
            loading='lazy'
          />
        </div>
      )}
    </article>
  );
}

function CpSubmissionEditor({
  problem,
  existing,
  judgeEnabled,
  statementCollapsed = false,
  onToggleStatement,
  onSaved,
}: {
  problem: CpProblem;
  existing?: CpSubmission;
  judgeEnabled: boolean;
  statementCollapsed?: boolean;
  onToggleStatement?: () => void;
  onSaved: () => void;
}) {
  const { user, preview, signIn, enterPreview, runCpSamples, submitCpSolution, notify } =
    useCamp();
  const initialLang: CpLanguage = existing?.language || 'cpp';
  const [language, setLanguage] = useState<CpLanguage>(initialLang);
  const [sourceCode, setSourceCode] = useState(
    () => existing?.source_code || CP_LANGUAGE_FILES[initialLang].template,
  );
  const [claimedTime, setClaimedTime] = useState(existing?.claimed_time_complexity || '');
  const [claimedSpace, setClaimedSpace] = useState(existing?.claimed_space_complexity || '');
  const [approachNotes, setApproachNotes] = useState(existing?.approach_notes || '');
  const [runningSamples, setRunningSamples] = useState(false);
  const [sampleResult, setSampleResult] = useState<CpSampleRunResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const nextLang = existing?.language || 'cpp';
    setLanguage(nextLang);
    setSourceCode(existing?.source_code || CP_LANGUAGE_FILES[nextLang].template);
    setClaimedTime(existing?.claimed_time_complexity || '');
    setClaimedSpace(existing?.claimed_space_complexity || '');
    setApproachNotes(existing?.approach_notes || '');
    setSampleResult(null);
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
          Sign in with GitHub to run sample tests and submit your code + complexity breakdown for{' '}
          <strong>{problem.problem_code}</strong>.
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
            <CheckCircle2 size={14} /> {existing.total_score}/40 marks
          </span>
        </div>

        <div className='cp-score-summary-grid cp-score-summary-grid-4'>
          <div className='cp-score-metric'>
            <span>Correctness</span>
            <strong>{existing.correctness_score ?? 0} / 10</strong>
          </div>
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
            <strong>{existing.total_score} / 40</strong>
          </div>
        </div>

        {existing.judge_verdict && existing.judge_verdict !== 'no_tests' && (
          <div className='cp-judge-banner'>
            <span className={judgeBadgeClass(existing.judge_verdict)}>
              {formatJudgeSummary(
                existing.judge_verdict,
                existing.passed_tests ?? 0,
                existing.total_tests ?? 0,
                existing.runtime_ms ?? null,
              )}
            </span>
            {existing.judge_message && (
              <p className='sync-note'>{existing.judge_message}</p>
            )}
          </div>
        )}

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

        {existing.approach_notes && (
          <>
            <label className='cp-field-label'>Approach notes</label>
            <p className='cp-notes-block'>{existing.approach_notes}</p>
          </>
        )}

        <p className='fine-print'>
          Evaluated submissions are locked so standings stay consistent.
        </p>
      </div>
    );
  }

  const hasSamples = (problem.sample_tests?.length ?? 0) > 0 ||
    Boolean(problem.sample_input || problem.sample_output);

  const handleLanguageChange = (nextLang: CpLanguage) => {
    setLanguage(nextLang);
    if (isStarterTemplate(sourceCode)) {
      setSourceCode(CP_LANGUAGE_FILES[nextLang].template);
    }
  };

  const handleRunSamples = async () => {
    if (runningSamples || submitting || sourceCode.trim().length < 5) return;
    setErrorMsg('');
    setFeedbackMsg('');
    setSampleResult(null);
    setRunningSamples(true);
    try {
      const res = await runCpSamples(problem.id, language, sourceCode);
      setSampleResult(res);
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'Could not run sample tests.';
      setErrorMsg(msg);
      notify(msg);
    } finally {
      setRunningSamples(false);
    }
  };

  const submitSolution = async () => {
    if (submitting || runningSamples) return;
    setErrorMsg('');
    setFeedbackMsg('');
    setSubmitting(true);
    try {
      await submitCpSolution({
        problem_id: problem.id,
        language,
        source_code: sourceCode,
        claimed_time_complexity: claimedTime,
        claimed_space_complexity: claimedSpace,
        approach_notes: approachNotes,
      });
      setFeedbackMsg(
        judgeEnabled && ((problem.sample_test_count ?? 0) + (problem.hidden_test_count ?? 0) > 0)
          ? 'Solution saved and queued for automated hidden-test verification.'
          : 'Solution saved for mentor evaluation.',
      );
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

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await submitSolution();
  };

  return (
    <div className='panel cp-arena-submit-card'>
      <div className='panel-title'>
        <div>
          <h2>Solution studio</h2>
          <p className='sync-note'>
            {existing
              ? 'Edit and resubmit until a mentor finalizes marks.'
              : 'Source code stays private to you and CP & DSA mentors.'}
          </p>
        </div>
        <div className='cp-eval-header-actions'>
          {onToggleStatement && (
            <button
              type='button'
              className='button secondary small-button'
              onClick={onToggleStatement}
              aria-pressed={statementCollapsed}
            >
              {statementCollapsed
                ? <><PanelLeftOpen size={14} /> Expand question</>
                : <><PanelLeftClose size={14} /> Dock question</>}
            </button>
          )}
          {existing && (
            <span className={submissionBadgeClass(existing.status)}>
              {STATUS_LABELS[existing.status]}
            </span>
          )}
        </div>
      </div>

      {existing?.judge_verdict && existing.judge_verdict !== 'no_tests' && (
        <div className='cp-judge-banner'>
          <div className='cp-judge-banner-head'>
            <span className={judgeBadgeClass(existing.judge_verdict)}>
              {formatJudgeSummary(
                existing.judge_verdict,
                existing.passed_tests ?? 0,
                existing.total_tests ?? 0,
                existing.runtime_ms ?? null,
              )}
            </span>
            {typeof existing.correctness_score === 'number' && (
              <span className='cp-total-pill'>
                Auto correctness: {existing.correctness_score} / 10
              </span>
            )}
          </div>
          {existing.judge_message && (
            <pre className='cp-judge-message'>{existing.judge_message}</pre>
          )}
        </div>
      )}

      {existing?.status === 'needs_revision' && existing.mentor_feedback && (
        <div className='notice cp-feedback-warning'>
          <strong>Mentor requested revision:</strong> {existing.mentor_feedback}
          {(existing.correctness_score !== null ||
            existing.time_complexity_score !== null ||
            existing.space_complexity_score !== null ||
            existing.structure_score !== null) && (
            <div className='sync-note'>
              Draft marks — Correctness: {existing.correctness_score ?? 0}/10 · Time:{' '}
              {existing.time_complexity_score ?? 0}/10 · Space:{' '}
              {existing.space_complexity_score ?? 0}/10 · Structure:{' '}
              {existing.structure_score ?? 0}/10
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
              onChange={(e) => handleLanguageChange(e.target.value as CpLanguage)}
              disabled={submitting || runningSamples}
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
              placeholder='e.g. O(n)'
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
              placeholder='e.g. O(1)'
              value={claimedSpace}
              onChange={(e) => setClaimedSpace(e.target.value)}
              disabled={submitting}
            />
          </div>
        </div>

        <div className='field'>
          <label htmlFor='cp-source-code'>Source code</label>
          <VsCodeEditor
            id='cp-source-code'
            language={language}
            value={sourceCode}
            onChange={setSourceCode}
            onRunSamples={judgeEnabled && hasSamples ? () => void handleRunSamples() : undefined}
            onSubmit={() => void submitSolution()}
            disabled={submitting}
          />
        </div>

        <div className='field'>
          <label htmlFor='cp-approach-notes'>Approach notes (optional)</label>
          <textarea
            id='cp-approach-notes'
            rows={2}
            maxLength={4000}
            placeholder='Brief summary of algorithm, invariant, or edge cases...'
            value={approachNotes}
            onChange={(e) => setApproachNotes(e.target.value)}
            disabled={submitting}
          />
        </div>

        {sampleResult && (
          <div className='cp-sample-run-box' role='status'>
            <div className='cp-judge-banner-head'>
              <span className={judgeBadgeClass(sampleResult.verdict)}>
                {formatJudgeSummary(
                  sampleResult.verdict,
                  sampleResult.passed_tests,
                  sampleResult.total_tests,
                  sampleResult.runtime_ms,
                )}
              </span>
            </div>
            {sampleResult.message && <p className='sync-note'>{sampleResult.message}</p>}
            {sampleResult.sample_results.length > 0 && (
              <div className='cp-sample-outcomes'>
                {sampleResult.sample_results.map((res) => (
                  <div
                    key={res.ordinal}
                    className={`cp-sample-outcome ${res.passed ? 'is-pass' : 'is-fail'}`}
                  >
                    <strong>
                      Sample #{res.ordinal} · {res.passed ? 'Passed' : 'Failed'}
                    </strong>
                    {res.actual_output !== undefined && (
                      <div className='cp-sample-diff'>
                        <span>
                          Expected: <code>{res.expected_output || '—'}</code>
                        </span>
                        <span>
                          Your output: <code>{res.actual_output || '—'}</code>
                        </span>
                      </div>
                    )}
                    {res.error && <pre className='cp-judge-message'>{res.error}</pre>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className='cp-submit-bar'>
          {judgeEnabled && hasSamples && (
            <button
              type='button'
              className='button secondary'
              disabled={runningSamples || submitting || sourceCode.trim().length < 5}
              onClick={() => void handleRunSamples()}
            >
              <Play size={15} />
              {runningSamples ? 'Running samples…' : 'Run sample tests'}
            </button>
          )}
          <button
            type='submit'
            className='button primary'
            disabled={submitting || runningSamples}
          >
            <Save size={16} />
            {submitting
              ? 'Submitting…'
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
            Ranked by total rubric marks (Correctness 10 + Time 10 + Space 10 + Structure 10 = 40
            per problem). Mentors are excluded.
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
        <span><b>40</b> max marks / problem</span>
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
                  <th>Correct</th>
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
                    <td>{row.correctness_score ?? 0}</td>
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
                        <small className='sync-note'> ({row.avg_score}/40 avg)</small>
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
  judgeEnabled,
  onGraded,
}: {
  submission: CpMentorSubmission;
  judgeEnabled: boolean;
  onGraded: () => void;
}) {
  const { gradeCpSubmission, requeueCpJudge, notify } = useCamp();
  const [correctnessScore, setCorrectnessScore] = useState<number>(
    submission.correctness_score ?? 0,
  );
  const [timeScore, setTimeScore] = useState<number>(submission.time_complexity_score ?? 8);
  const [spaceScore, setSpaceScore] = useState<number>(submission.space_complexity_score ?? 8);
  const [structureScore, setStructureScore] = useState<number>(submission.structure_score ?? 8);
  const [status, setStatus] = useState<'evaluated' | 'needs_revision'>(
    submission.status === 'needs_revision' ? 'needs_revision' : 'evaluated',
  );
  const [feedback, setFeedback] = useState(submission.mentor_feedback || '');
  const [busy, setBusy] = useState(false);
  const [requeueBusy, setRequeueBusy] = useState(false);

  useEffect(() => {
    setCorrectnessScore(submission.correctness_score ?? 0);
    setTimeScore(submission.time_complexity_score ?? 8);
    setSpaceScore(submission.space_complexity_score ?? 8);
    setStructureScore(submission.structure_score ?? 8);
    setStatus(submission.status === 'needs_revision' ? 'needs_revision' : 'evaluated');
    setFeedback(submission.mentor_feedback || '');
  }, [
    submission.id,
    submission.correctness_score,
    submission.time_complexity_score,
    submission.space_complexity_score,
    submission.structure_score,
    submission.status,
    submission.mentor_feedback,
  ]);

  const langLabel = CP_LANGUAGES.find((l) => l.id === submission.language)?.label ||
    submission.language;
  const computedTotal = correctnessScore + timeScore + spaceScore + structureScore;

  const handleRerunJudge = async () => {
    setRequeueBusy(true);
    try {
      await requeueCpJudge(submission.id);
      notify(`Queued ${submission.problem_code} for automated re-check.`);
      onGraded();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not re-queue submission.');
    } finally {
      setRequeueBusy(false);
    }
  };

  const handleGradeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await gradeCpSubmission({
        submission_id: submission.id,
        correctness_score: correctnessScore,
        time_complexity_score: timeScore,
        space_complexity_score: spaceScore,
        structure_score: structureScore,
        mentor_feedback: feedback,
        status,
      });
      notify(`Saved evaluation (${computedTotal}/40) for @${submission.username}.`);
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
            ? `Evaluated · ${submission.total_score}/40`
            : STATUS_LABELS[submission.status]}
        </span>
      </div>

      <div className='cp-judge-banner'>
        <div className='cp-judge-banner-head'>
          <span className={judgeBadgeClass(submission.judge_verdict)}>
            {formatJudgeSummary(
              submission.judge_verdict,
              submission.passed_tests ?? 0,
              submission.total_tests ?? 0,
              submission.runtime_ms ?? null,
            )}
          </span>
          {typeof submission.memory_kb === 'number' && (
            <span className='sync-note'>
              Peak memory: {(submission.memory_kb / 1024).toFixed(1)} MB
            </span>
          )}
          {judgeEnabled && (
            <button
              type='button'
              className='button secondary small-button'
              disabled={requeueBusy || busy}
              onClick={() => void handleRerunJudge()}
            >
              <RefreshCw size={13} /> {requeueBusy ? 'Queuing…' : 'Re-run judge'}
            </button>
          )}
        </div>
        {submission.judge_message && (
          <pre className='cp-judge-message'>{submission.judge_message}</pre>
        )}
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

      <div>
        <span className='cp-field-label'>Source code</span>
        <pre className='code-preview cp-code-scroll'>{submission.source_code}</pre>
      </div>

      <form className='cp-grade-form' onSubmit={handleGradeSubmit}>
        <div className='cp-grade-selects cp-grade-selects-5'>
          <div className='field'>
            <label htmlFor={`corr-${submission.id}`}>Correctness (0–10)</label>
            <select
              id={`corr-${submission.id}`}
              value={String(correctnessScore)}
              onChange={(e) => setCorrectnessScore(Number(e.target.value))}
              disabled={busy}
            >
              {SCORE_OPTIONS.map((v) => (
                <option key={v} value={String(v)}>{v} / 10</option>
              ))}
            </select>
          </div>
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
            <span className='cp-total-pill'>Total: {computedTotal} / 40</span>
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
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [statementTab, setStatementTab] = useState<StatementTab>('statement');
  const [statementCollapsed, setStatementCollapsed] = useState(false);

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
  const judgeEnabled = Boolean(arenaRead.data?.judge_enabled ?? true);

  // Poll cleanly while backend online judge finishes async verification.
  useEffect(() => {
    if (
      mySubmission?.judge_verdict === 'pending' ||
      mySubmission?.judge_verdict === 'running'
    ) {
      const timer = setTimeout(() => arenaRead.reload(), 2500);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [mySubmission?.judge_verdict, mySubmission?.updated_at, arenaRead.reload]);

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

  const samples = problem.sample_tests && problem.sample_tests.length > 0
    ? problem.sample_tests
    : problem.sample_input || problem.sample_output
    ? [{ ordinal: 1, stdin: problem.sample_input, expected_output: problem.sample_output, is_hidden: false }]
    : [];

  const totalAutoTests = (problem.sample_test_count ?? samples.length) +
    (problem.hidden_test_count ?? 0);
  const editorialUnlocked = Boolean(problem.editorial_is_unlocked);
  const weekEditorialResources = (arenaRead.data?.editorial_resources || []).filter(
    (item) => item.week_number === problem.week_number,
  );
  const canViewProblemEditorial = isCpMentor || editorialUnlocked;

  return (
    <div className='container page cp-arena-page cp-solve-page'>
      <div className='cp-solve-topbar'>
        <Link to='/cp-dsa' className='breadcrumb'>
          CP &amp; DSA Arena / Week {problem.week_number} / {problem.problem_code}
        </Link>
        <div className='cp-eval-header-actions'>
          <Link to='/cp-dsa?tab=editorials' className='button secondary small-button'>
            <BookOpen size={14} /> Editorial &amp; Resources
          </Link>
          {isCpMentor && (
            <Link to='/cp-dsa?tab=mentor' className='button secondary small-button'>
              Problem Bank
            </Link>
          )}
        </div>
      </div>

      <div className={`cp-arena-split ${statementCollapsed ? 'is-statement-collapsed' : ''}`}>
        {statementCollapsed
          ? (
            <aside className='panel cp-statement-dock' aria-label='Collapsed problem statement sidebar'>
              <button
                type='button'
                className='button secondary small-button cp-dock-expand-btn'
                aria-label='Expand problem statement'
                title='Expand problem statement'
                onClick={() => setStatementCollapsed(false)}
              >
                <PanelLeftOpen size={16} />
                <span>Expand</span>
              </button>
              <span className='cp-problem-code'>{problem.problem_code}</span>
              <span className='domain-label cp-dsa'>W{problem.week_number}</span>
              <span className='cp-dock-vertical-title'>{problem.title}</span>
            </aside>
          )
          : (
            <section className='panel cp-statement-card'>
              <div className='cp-statement-header'>
                <div className='cp-statement-header-top'>
                  <div className='cp-statement-badges'>
                    <span className='domain-label cp-dsa'>Week {problem.week_number}</span>
                    <span className='cp-problem-code'>{problem.problem_code}</span>
                    <span className={`cp-diff diff-${problem.difficulty}`}>
                      {CP_DIFFICULTY_LABELS[problem.difficulty]}
                    </span>
                    {(problem.topic_tags || []).map((topic) => (
                      <span className='cp-topic-pill' key={topic}>{topic}</span>
                    ))}
                    {!problem.is_published && (
                      <span className='status status-pending'>Draft (Mentor view)</span>
                    )}
                  </div>
                  <button
                    type='button'
                    className='button secondary small-button cp-dock-collapse-btn'
                    aria-label='Collapse problem to sidebar'
                    onClick={() => setStatementCollapsed(true)}
                  >
                    <PanelLeftClose size={14} /> Dock
                  </button>
                </div>
                <h1>{problem.title}</h1>
                <div className='cp-statement-meta'>
              {problem.deadline_at && (
                <span>
                  <Clock size={14} /> Due {formatDate(problem.deadline_at)}
                </span>
              )}
              <span>
                {totalAutoTests > 0
                  ? `${problem.sample_test_count ?? samples.length} sample + ${problem.hidden_test_count ?? 0} hidden tests`
                  : 'Manual review problem'}
              </span>
              <span>
                {problem.submission_count ?? 0} submissions · {problem.evaluated_count ?? 0} evaluated
              </span>
            </div>
          </div>

          <div className='cp-statement-tabs' role='tablist' aria-label='Problem sections'>
            <button
              type='button'
              role='tab'
              aria-selected={statementTab === 'statement'}
              className={statementTab === 'statement' ? 'active' : ''}
              onClick={() => setStatementTab('statement')}
            >
              <FileText size={14} /> Problem statement
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={statementTab === 'editorial'}
              className={statementTab === 'editorial' ? 'active' : ''}
              onClick={() => setStatementTab('editorial')}
            >
              <BookOpen size={14} /> Editorial &amp; Resources
            </button>
          </div>

          {statementTab === 'editorial'
            ? (
              <div className='cp-editorial-panel'>
                <div className='cp-statement-body'>
                  {weekEditorialResources.length > 0 && (
                    <div className='cp-editorial-inline-list'>
                      {weekEditorialResources.map((item) => (
                        <CpEditorialResourceCard
                          key={item.id}
                          item={item}
                          isMentor={isCpMentor}
                        />
                      ))}
                    </div>
                  )}

                  {canViewProblemEditorial && problem.editorial_md?.trim()
                    ? (
                      <>
                        {!editorialUnlocked && isCpMentor && (
                          <div className='notice cp-feedback-warning'>
                            <strong>Mentor preview:</strong> This problem note is not unlocked yet.
                          </div>
                        )}
                        <pre className='cp-editorial-body'>{problem.editorial_md}</pre>
                      </>
                    )
                    : weekEditorialResources.length === 0 && (
                      <Empty title={`Week ${problem.week_number} Editorial & Resources coming soon.`}>
                        <p>
                          Mentors share the weekly walkthrough PDF / Google Doc in the{' '}
                          <Link to='/cp-dsa?tab=editorials' className='text-link'>
                            Editorial and Resources
                          </Link>{' '}
                          section at the end of Week {problem.week_number}.
                        </p>
                      </Empty>
                    )}
                </div>
              </div>
            )
            : (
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

                {samples.map((sample, idx) => (
                  <div className='cp-samples-grid' key={sample.id || idx}>
                    <div className='cp-sample-box'>
                      <div className='cp-sample-head'>
                        <strong>Sample Input {samples.length > 1 ? `#${idx + 1}` : ''}</strong>
                        {sample.stdin && (
                          <button
                            type='button'
                            className='text-link'
                            onClick={() => {
                              void navigator.clipboard?.writeText(sample.stdin);
                              setCopiedIdx(idx);
                              setTimeout(() => setCopiedIdx(null), 1800);
                            }}
                          >
                            {copiedIdx === idx ? <Check size={13} /> : <Copy size={13} />}{' '}
                            {copiedIdx === idx ? 'Copied' : 'Copy'}
                          </button>
                        )}
                      </div>
                      <pre>{sample.stdin || '—'}</pre>
                    </div>
                    <div className='cp-sample-box'>
                      <div className='cp-sample-head'>
                        <strong>Sample Output {samples.length > 1 ? `#${idx + 1}` : ''}</strong>
                      </div>
                      <pre>{sample.expected_output || '—'}</pre>
                    </div>
                  </div>
                ))}

                {problem.additional_requirements && (
                  <div className='notice cp-additional-req'>
                    <strong>Mentor Note:</strong> {problem.additional_requirements}
                  </div>
                )}
              </div>
            )}
        </section>
          )}

        <CpSubmissionEditor
          problem={problem}
          existing={mySubmission}
          judgeEnabled={judgeEnabled}
          statementCollapsed={statementCollapsed}
          onToggleStatement={() => setStatementCollapsed((v) => !v)}
          onSaved={() => arenaRead.reload()}
        />
      </div>
    </div>
  );
}

export function CpArena() {
  const {
    user,
    role,
    data,
    notify,
    importCpProblem,
    saveCpProblem,
    deleteCpProblem,
    uploadCpEditorialPdf,
    saveCpEditorialResource,
    deleteCpEditorialResource,
    requeueCpJudge,
    bulkFinalizeFailedCp,
  } = useCamp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedWeek, setSelectedWeek] = useState<number | null>(() => {
    const raw = searchParams.get('week');
    return raw && Number.isInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : null;
  });

  const [problemDraft, setProblemDraft] = useState<CpProblemInput>(problemDefaultDraft);
  const [topicText, setTopicText] = useState('');
  const [importPlatform, setImportPlatform] = useState<CpImportPlatform>('auto');
  const [importRef, setImportRef] = useState('');
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    url: string;
    message: string;
    isWarning: boolean;
  } | null>(null);
  const [problemBusy, setProblemBusy] = useState(false);
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>('');
  const [editorialFormOpen, setEditorialFormOpen] = useState(false);
  const [editorialDraft, setEditorialDraft] = useState<CpEditorialResourceInput>(editorialDefaultDraft);
  const [uploadingEditorialPdf, setUploadingEditorialPdf] = useState(false);
  const [savingEditorial, setSavingEditorial] = useState(false);
  const [confirmDeleteEditorialId, setConfirmDeleteEditorialId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'submitted' | 'needs_revision' | 'evaluated'>('all');
  const [judgeFilter, setJudgeFilter] = useState<JudgeFilter>('all');
  const [problemFilter, setProblemFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [reviewingSubmissionId, setReviewingSubmissionId] = useState<string>('');
  const [confirmBulkFinalize, setConfirmBulkFinalize] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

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
  const activeTab: ArenaTab = rawTab === 'editorials'
    ? 'editorials'
    : rawTab === 'standings'
    ? 'standings'
    : rawTab === 'create' && isCpMentor
    ? 'create'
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
  const editorialResources = arenaRead.data?.editorial_resources || [];
  const mySubmissions = arenaRead.data?.my_submissions || [];
  const standings = arenaRead.data?.standings || [];
  const judgeEnabled = Boolean(
    mentorRead.data?.judge_enabled ?? arenaRead.data?.judge_enabled ?? true,
  );

  // Refresh Evaluator automatically if any submissions are waiting on OnlineCompiler.io.
  useEffect(() => {
    const queueList = mentorRead.data?.submissions || [];
    const hasActiveJudge = (activeTab === 'evaluator' &&
      queueList.some((s) => s.judge_verdict === 'pending' || s.judge_verdict === 'running')) ||
      (activeTab === 'problems' &&
        mySubmissions.some((s) => s.judge_verdict === 'pending' || s.judge_verdict === 'running'));
    if (!hasActiveJudge) return undefined;
    const timer = setTimeout(() => {
      if (activeTab === 'evaluator') mentorRead.reload();
      else arenaRead.reload();
    }, 3000);
    return () => clearTimeout(timer);
  }, [activeTab, mentorRead.data?.submissions, mySubmissions, mentorRead.reload, arenaRead.reload]);

  const availableWeeks = useMemo(() => {
    const weeks = new Set<number>([1, 2, 3]);
    for (const p of problems) weeks.add(p.week_number);
    for (const p of mentorRead.data?.problems || []) weeks.add(p.week_number);
    for (const r of editorialResources) weeks.add(r.week_number);
    for (const r of mentorRead.data?.editorial_resources || []) weeks.add(r.week_number);
    return [...weeks].sort((a, b) => a - b);
  }, [problems, mentorRead.data?.problems, editorialResources, mentorRead.data?.editorial_resources]);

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

  const resetProblemForm = () => {
    setProblemDraft(problemDefaultDraft());
    setTopicText('');
    setImportNotice(null);
    setShowOptionalFields(false);
  };

  const startEditProblem = (prob: CpProblem) => {
    const tags = prob.topic_tags || [];
    setTopicText(tags.join(', '));
    setImportNotice(null);
    setShowOptionalFields(
      Boolean(
        prob.input_format ||
          prob.output_format ||
          prob.constraints_text ||
          prob.deadline_at ||
          prob.editorial_md ||
          prob.editorial_published,
      ),
    );
    setProblemDraft({
      id: prob.id,
      week_number: prob.week_number,
      problem_code: prob.problem_code,
      title: prob.title,
      difficulty: prob.difficulty,
      topic_tags: tags,
      statement: prob.statement,
      input_format: prob.input_format,
      output_format: prob.output_format,
      constraints_text: prob.constraints_text,
      sample_input: prob.sample_input,
      sample_output: prob.sample_output,
      additional_requirements: prob.additional_requirements,
      deadline_at: toDatetimeLocalValue(prob.deadline_at),
      is_published: prob.is_published,
      editorial_md: prob.editorial_md || '',
      editorial_published: Boolean(prob.editorial_published),
      editorial_unlock_at: toDatetimeLocalValue(prob.editorial_unlock_at),
      test_cases: prob.test_cases && prob.test_cases.length > 0
        ? prob.test_cases.map((tc, i) => ({
          id: tc.id,
          ordinal: tc.ordinal || i + 1,
          stdin: tc.stdin,
          expected_output: tc.expected_output,
          is_hidden: tc.is_hidden,
          time_limit_ms: tc.time_limit_ms ?? 2000,
          memory_limit_mb: tc.memory_limit_mb ?? 256,
        }))
        : prob.sample_input || prob.sample_output
        ? [{
          ordinal: 1,
          stdin: prob.sample_input,
          expected_output: prob.sample_output,
          is_hidden: false,
          time_limit_ms: 2000,
          memory_limit_mb: 256,
        }]
        : [],
    });
    setTab('create');
  };

  const toggleTopicChip = (topic: string) => {
    const current = normalizeTopicTags(topicText);
    const exists = current.some((t) => t.toLowerCase() === topic.toLowerCase());
    const nextTags = exists
      ? current.filter((t) => t.toLowerCase() !== topic.toLowerCase())
      : normalizeTopicTags([...current, topic]);
    setTopicText(nextTags.join(', '));
  };

  const updateDraftTest = (index: number, patch: Partial<CpTestCase>) => {
    setProblemDraft((prev) => {
      const list = [...(prev.test_cases || [])];
      list[index] = { ...(list[index] || { stdin: '', expected_output: '', is_hidden: true }), ...patch };
      return { ...prev, test_cases: list };
    });
  };

  const addDraftTest = (isHidden: boolean) => {
    setProblemDraft((prev) => {
      const list = [...(prev.test_cases || [])];
      list.push({
        ordinal: list.length + 1,
        stdin: '',
        expected_output: '',
        is_hidden: isHidden,
        time_limit_ms: 2000,
        memory_limit_mb: 256,
      });
      return { ...prev, test_cases: list };
    });
  };

  const removeDraftTest = (index: number) => {
    setProblemDraft((prev) => ({
      ...prev,
      test_cases: (prev.test_cases || []).filter((_, idx) => idx !== index),
    }));
  };

  const handleImportExternal = async () => {
    setImportNotice(null);
    setImporting(true);
    try {
      const imported: CpImportedProblem = await importCpProblem(importPlatform, importRef);
      const nextTopics = normalizeTopicTags([...normalizeTopicTags(topicText), ...(imported.tags || [])]);
      setTopicText(nextTopics.join(', '));
      setProblemDraft((prev) => {
        const existingTests = [...(prev.test_cases || [])];
        if (imported.sample_input || imported.sample_output) {
          const sampleEntry: CpTestCase = {
            ordinal: 1,
            stdin: imported.sample_input || '',
            expected_output: imported.sample_output || '',
            is_hidden: false,
            time_limit_ms: 2000,
            memory_limit_mb: 256,
          };
          const firstIdx = existingTests.findIndex((t) => !t.is_hidden);
          if (firstIdx >= 0 && !existingTests[firstIdx].stdin && !existingTests[firstIdx].expected_output) {
            existingTests[firstIdx] = sampleEntry;
          } else if (firstIdx < 0) {
            existingTests.unshift(sampleEntry);
          }
        }
        return {
          ...prev,
          problem_code: imported.problem_code || prev.problem_code,
          title: imported.title || prev.title,
          difficulty: imported.difficulty || prev.difficulty,
          topic_tags: nextTopics,
          statement: imported.statement || prev.statement,
          input_format: imported.input_format ?? '',
          output_format: imported.output_format ?? '',
          constraints_text: imported.constraints_text || '',
          sample_input: imported.sample_input || '',
          sample_output: imported.sample_output || '',
          test_cases: existingTests,
        };
      });
      if (imported.input_format || imported.output_format || imported.constraints_text) {
        setShowOptionalFields(true);
      }
      if (imported.warning) {
        setImportNotice({ url: imported.source_url, message: imported.warning, isWarning: true });
        notify(`Imported ${imported.problem_code} metadata — check the form notice.`);
      } else {
        setImportNotice({
          url: imported.source_url,
          message: `Fetched "${imported.title}" (${imported.problem_code}). Add hidden test cases below before publishing.`,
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
      const cleanedTests = (problemDraft.test_cases || []).filter(
        (t) => t.stdin.trim() !== '' || t.expected_output.trim() !== '',
      );
      await saveCpProblem({
        ...problemDraft,
        topic_tags: normalizeTopicTags(topicText),
        deadline_at: problemDraft.deadline_at ? problemDraft.deadline_at : null,
        editorial_unlock_at: problemDraft.editorial_unlock_at
          ? problemDraft.editorial_unlock_at
          : null,
        test_cases: cleanedTests,
      });
      notify(
        problemDraft.id
          ? `Updated problem ${problemDraft.problem_code}.`
          : `Published problem ${problemDraft.problem_code}.`,
      );
      resetProblemForm();
      setTab('mentor');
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
      if (problemDraft.id === problem.id) resetProblemForm();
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
        prob.title.toLowerCase().includes(normalizedSearch) ||
        (prob.topic_tags || []).some((t) => t.toLowerCase().includes(normalizedSearch)),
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
        p.title.toLowerCase().includes(normalizedSearch) ||
        (p.topic_tags || []).some((t) => t.toLowerCase().includes(normalizedSearch)),
    )
    : weekScopedMentorProblems;

  const activeEditorialPool =
    isCpMentor && mentorRead.data?.editorial_resources
      ? mentorRead.data.editorial_resources
      : editorialResources;
  const weekScopedEditorials = activeEditorialPool.filter(
    (item) => selectedWeek === null || item.week_number === selectedWeek,
  );
  const filteredEditorials = normalizedSearch
    ? weekScopedEditorials.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedSearch) ||
        (item.description || '').toLowerCase().includes(normalizedSearch) ||
        (item.file_name || '').toLowerCase().includes(normalizedSearch) ||
        `week ${item.week_number}`.includes(normalizedSearch),
    )
    : weekScopedEditorials;

  const handleEditorialPdfUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingEditorialPdf(true);
    try {
      const uploaded = await uploadCpEditorialPdf(file);
      setEditorialDraft((prev) => ({
        ...prev,
        resource_kind: 'pdf',
        resource_url: uploaded.url,
        file_name: uploaded.file_name,
        title: prev.title.trim()
          ? prev.title
          : uploaded.file_name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' '),
      }));
      notify(`Uploaded ${uploaded.file_name}. Review details and save to publish.`);
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not upload PDF.');
    } finally {
      setUploadingEditorialPdf(false);
    }
  };

  const handleSaveEditorialResource = async (event: FormEvent) => {
    event.preventDefault();
    setSavingEditorial(true);
    try {
      await saveCpEditorialResource({
        ...editorialDraft,
        unlock_at: editorialDraft.unlock_at ? editorialDraft.unlock_at : null,
      });
      notify(
        editorialDraft.id
          ? `Updated editorial "${editorialDraft.title}".`
          : `Shared Week ${editorialDraft.week_number} editorial "${editorialDraft.title}".`,
      );
      setEditorialDraft(editorialDefaultDraft());
      setEditorialFormOpen(false);
      mentorRead.reload();
      arenaRead.reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not save editorial resource.');
    } finally {
      setSavingEditorial(false);
    }
  };

  const handleDeleteEditorialResource = async (item: CpEditorialResource) => {
    try {
      await deleteCpEditorialResource(item.id);
      setConfirmDeleteEditorialId('');
      if (editorialDraft.id === item.id) {
        setEditorialDraft(editorialDefaultDraft());
        setEditorialFormOpen(false);
      }
      notify(`Removed "${item.title}".`);
      mentorRead.reload();
      arenaRead.reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not remove editorial resource.');
    }
  };

  const mentorSubmissions = mentorRead.data?.submissions || [];
  const filteredMentorSubmissions = mentorSubmissions.filter((sub) => {
    if (selectedWeek !== null && sub.week_number !== selectedWeek) return false;
    if (statusFilter !== 'all' && sub.status !== statusFilter) return false;
    if (problemFilter !== 'all' && sub.problem_id !== problemFilter) return false;
    if (judgeFilter === 'accepted' && sub.judge_verdict !== 'accepted') return false;
    if (judgeFilter === 'failed' && !FAILED_VERDICTS.has(sub.judge_verdict || 'no_tests')) {
      return false;
    }
    if (
      judgeFilter === 'pending' &&
      sub.judge_verdict !== 'pending' &&
      sub.judge_verdict !== 'running'
    ) {
      return false;
    }
    if (
      normalizedSearch &&
      !sub.username.toLowerCase().includes(normalizedSearch) &&
      !(sub.display_name || '').toLowerCase().includes(normalizedSearch) &&
      !sub.problem_code.toLowerCase().includes(normalizedSearch) &&
      !sub.problem_title.toLowerCase().includes(normalizedSearch)
    ) {
      return false;
    }
    return true;
  });

  const failedEvaluatableCount = mentorSubmissions.filter(
    (s) =>
      s.status !== 'evaluated' &&
      s.user_id !== user?.id &&
      FAILED_VERDICTS.has(s.judge_verdict || 'no_tests') &&
      (selectedWeek === null || s.week_number === selectedWeek) &&
      (problemFilter === 'all' || s.problem_id === problemFilter),
  ).length;

  const handleBulkFinalizeFailed = async () => {
    setBulkBusy(true);
    try {
      const finalized = await bulkFinalizeFailedCp(
        problemFilter !== 'all' ? problemFilter : null,
        selectedWeek,
      );
      setConfirmBulkFinalize(false);
      notify(
        finalized > 0
          ? `Finalized ${finalized} failed submission${finalized === 1 ? '' : 's'}.`
          : 'No failed submissions matched.',
      );
      mentorRead.reload();
      arenaRead.reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Could not finalize failed runs.');
    } finally {
      setBulkBusy(false);
    }
  };

  const reviewingSubmission = mentorSubmissions.find((s) => s.id === reviewingSubmissionId) || null;
  const selectedTopics = normalizeTopicTags(topicText);

  return (
    <div className='container page cp-arena-page'>
      <PageHeading
        eyebrow='Algorithm Bastion · Automated Online Judge'
        title='CP & DSA Coding Arena.'
        description='Solve weekly challenges and submit your source code with claimed complexity bounds. Correctness is verified automatically against hidden test cases (10), and mentors evaluate Time Complexity (10), Space Complexity (10), and Overall Structure (10).'
      >
        <div className='cp-arena-rubric-pill'>
          <PixelItem name='sword' size={28} />
          <div>
            <strong>40 marks / problem</strong>
            <span>Correctness 10 · Time 10 · Space 10 · Structure 10</span>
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
            aria-selected={activeTab === 'editorials'}
            className={activeTab === 'editorials' ? 'active' : ''}
            onClick={() => setTab('editorials')}
          >
            Editorial and Resources ({activeEditorialPool.length})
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
                Problem Bank ({mentorAllProblems.length})
              </button>
              <button
                type='button'
                role='tab'
                aria-selected={activeTab === 'create'}
                className={activeTab === 'create' ? 'active' : ''}
                onClick={() => {
                  if (!problemDraft.id) resetProblemForm();
                  setTab('create');
                }}
              >
                {problemDraft.id ? `Edit ${problemDraft.problem_code}` : '+ Create Problem'}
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

      {activeTab !== 'evaluator' && activeTab !== 'create' && (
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
                  : activeTab === 'editorials'
                  ? 'Search editorials and resources'
                  : activeTab === 'mentor'
                  ? 'Search mentor problems'
                  : 'Search problems'
              }
              placeholder={
                activeTab === 'standings'
                  ? 'Search participant name or @username...'
                  : activeTab === 'editorials'
                  ? 'Search PDFs, Docs, notes, or week...'
                  : activeTab === 'mentor'
                  ? 'Search problem code, title, or topic...'
                  : 'Search by code, title, or topic...'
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
                        <button
                          type='button'
                          className='text-link'
                          onClick={() => {
                            resetProblemForm();
                            setTab('create');
                          }}
                        >
                          + Create a coding problem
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
                        <th>Tests</th>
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
                        const sampleCt = prob.sample_test_count ?? prob.sample_tests?.length ?? 0;
                        const hiddenCt = prob.hidden_test_count ?? 0;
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
                              <div className='cp-inline-tags'>
                                {(prob.topic_tags || []).map((tag) => (
                                  <span className='cp-topic-pill' key={tag}>{tag}</span>
                                ))}
                                {prob.editorial_is_unlocked && (
                                  <span className='cp-topic-pill cp-editorial-badge'>
                                    <BookOpen size={11} /> Editorial
                                  </span>
                                )}
                                {!prob.is_published && (
                                  <span className='status status-pending'>Draft</span>
                                )}
                              </div>
                            </td>
                            <td>Week {prob.week_number}</td>
                            <td>
                              <span className={`cp-diff diff-${prob.difficulty}`}>
                                {CP_DIFFICULTY_LABELS[prob.difficulty]}
                              </span>
                            </td>
                            <td>
                              {sampleCt + hiddenCt > 0
                                ? `${sampleCt} sample · ${hiddenCt} hidden`
                                : `${prob.submission_count ?? 0} sent`}
                            </td>
                            <td>
                              {sub
                                ? (
                                  sub.status === 'evaluated'
                                    ? (
                                      <span className='status status-approved'>
                                        Evaluated · {sub.total_score}/40
                                      </span>
                                    )
                                    : (
                                      <span className={judgeBadgeClass(sub.judge_verdict)}>
                                        {formatJudgeSummary(
                                          sub.judge_verdict,
                                          sub.passed_tests ?? 0,
                                          sub.total_tests ?? 0,
                                        )}
                                      </span>
                                    )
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

      {!arenaRead.loading && activeTab === 'editorials' && (
        <section className='panel cp-editorial-resources-panel'>
          <div className='panel-title'>
            <div>
              <h2>Editorial and Resources ({filteredEditorials.length})</h2>
              <p className='sync-note'>
                Weekly solution walkthrough PDFs, Google Docs, and complexity notes shared by CP &amp; DSA mentors.
              </p>
            </div>
            {isCpMentor && (
              <button
                type='button'
                className='button primary small-button'
                onClick={() => {
                  if (editorialFormOpen) {
                    setEditorialFormOpen(false);
                    setEditorialDraft(editorialDefaultDraft());
                  } else {
                    setEditorialDraft({
                      ...editorialDefaultDraft(),
                      week_number: selectedWeek || 1,
                    });
                    setEditorialFormOpen(true);
                  }
                }}
              >
                {editorialFormOpen
                  ? <><X size={14} /> Close form</>
                  : <><Plus size={15} /> Share PDF / Doc</>}
              </button>
            )}
          </div>

          {isCpMentor && editorialFormOpen && (
            <form className='form-grid cp-builder-section cp-editorial-form' onSubmit={handleSaveEditorialResource}>
              <div className='cp-builder-section-head'>
                <h3>
                  {editorialDraft.id
                    ? `Edit "${editorialDraft.title || 'editorial resource'}"`
                    : 'Share weekly editorial PDF or Google Doc'}
                </h3>
                <p>
                  Upload a PDF from your device or paste a Google Docs / Google Drive PDF share link.
                </p>
              </div>

              <div className='cp-editor-meta-grid'>
                <div className='field'>
                  <label htmlFor='cp-editorial-week'>Week</label>
                  <input
                    id='cp-editorial-week'
                    type='number'
                    min={1}
                    max={10}
                    required
                    value={editorialDraft.week_number}
                    onChange={(e) =>
                      setEditorialDraft((d) => ({
                        ...d,
                        week_number: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                      }))}
                  />
                </div>
                <div className='field'>
                  <label htmlFor='cp-editorial-kind'>Resource type</label>
                  <select
                    id='cp-editorial-kind'
                    value={editorialDraft.resource_kind}
                    onChange={(e) =>
                      setEditorialDraft((d) => ({
                        ...d,
                        resource_kind: e.target.value as CpEditorialKind,
                      }))}
                  >
                    <option value='pdf'>PDF Document</option>
                    <option value='doc'>Google Doc / Slides</option>
                    <option value='link'>External Notes Link</option>
                  </select>
                </div>
                <div className='field'>
                  <label htmlFor='cp-editorial-unlock'>Unlock date (optional)</label>
                  <input
                    id='cp-editorial-unlock'
                    type='datetime-local'
                    value={editorialDraft.unlock_at || ''}
                    onChange={(e) =>
                      setEditorialDraft((d) => ({ ...d, unlock_at: e.target.value }))}
                  />
                </div>
              </div>

              <div className='field'>
                <label htmlFor='cp-editorial-title'>Title</label>
                <input
                  id='cp-editorial-title'
                  type='text'
                  required
                  maxLength={140}
                  placeholder='e.g. Week 1 Official Editorial & Solutions PDF'
                  value={editorialDraft.title}
                  onChange={(e) =>
                    setEditorialDraft((d) => ({ ...d, title: e.target.value }))}
                />
              </div>

              <div className='cp-editorial-upload-row'>
                <div className='field cp-editorial-url-field'>
                  <label htmlFor='cp-editorial-url'>PDF or Google Docs URL (https://)</label>
                  <input
                    id='cp-editorial-url'
                    type='url'
                    required
                    maxLength={800}
                    placeholder='https://drive.google.com/file/d/.../view or https://docs.google.com/document/d/...'
                    value={editorialDraft.resource_url}
                    onChange={(e) =>
                      setEditorialDraft((d) => ({ ...d, resource_url: e.target.value }))}
                  />
                </div>
                <div className='field cp-editorial-file-field'>
                  <label htmlFor='cp-editorial-pdf-file'>Or upload PDF file (max 15 MB)</label>
                  <label className='button secondary small-button cp-file-upload-btn' htmlFor='cp-editorial-pdf-file'>
                    <Upload size={14} />
                    <span>{uploadingEditorialPdf ? 'Uploading PDF…' : 'Upload PDF'}</span>
                  </label>
                  <input
                    id='cp-editorial-pdf-file'
                    className='sr-only'
                    type='file'
                    accept='application/pdf,.pdf'
                    disabled={uploadingEditorialPdf || savingEditorial}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleEditorialPdfUpload(file);
                    }}
                  />
                </div>
              </div>

              <div className='field'>
                <label htmlFor='cp-editorial-desc'>Notes / topics covered (optional)</label>
                <textarea
                  id='cp-editorial-desc'
                  rows={2}
                  maxLength={2000}
                  placeholder='Problems covered, hints, or key complexity takeaways...'
                  value={editorialDraft.description || ''}
                  onChange={(e) =>
                    setEditorialDraft((d) => ({ ...d, description: e.target.value }))}
                />
              </div>

              <div className='cp-create-footer'>
                <label className='cp-checkbox-label' htmlFor='cp-editorial-published'>
                  <input
                    id='cp-editorial-published'
                    type='checkbox'
                    checked={editorialDraft.is_published !== false}
                    onChange={(e) =>
                      setEditorialDraft((d) => ({ ...d, is_published: e.target.checked }))}
                  />
                  <span>Visible to participants</span>
                </label>

                <div className='admin-announcement-submit'>
                  <button
                    type='button'
                    className='button secondary'
                    onClick={() => {
                      setEditorialFormOpen(false);
                      setEditorialDraft(editorialDefaultDraft());
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type='submit'
                    className='button primary'
                    disabled={savingEditorial || uploadingEditorialPdf}
                  >
                    <Save size={15} />
                    {savingEditorial
                      ? 'Saving…'
                      : editorialDraft.id
                      ? 'Save editorial changes'
                      : 'Publish editorial PDF / Doc'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {filteredEditorials.length === 0
            ? (
              <Empty
                title={
                  normalizedSearch
                    ? 'No editorial PDFs or Docs match your search.'
                    : selectedWeek
                    ? `No Week ${selectedWeek} editorial shared yet.`
                    : 'No weekly editorials shared yet.'
                }
              >
                <p>
                  {isCpMentor
                    ? 'Click "Share PDF / Doc" above to upload or link this week’s editorial document.'
                    : 'Mentors publish weekly solution walkthrough PDFs and Google Docs here at the end of each week.'}
                </p>
              </Empty>
            )
            : (
              <div className='cp-editorial-grid'>
                {filteredEditorials.map((item) => (
                  <CpEditorialResourceCard
                    key={item.id}
                    item={item}
                    isMentor={isCpMentor}
                    confirmDeleteId={confirmDeleteEditorialId}
                    setConfirmDeleteId={setConfirmDeleteEditorialId}
                    onEdit={(target) => {
                      setEditorialDraft({
                        id: target.id,
                        week_number: target.week_number,
                        title: target.title,
                        description: target.description || '',
                        resource_kind: target.resource_kind,
                        resource_url: target.resource_url,
                        file_name: target.file_name || '',
                        is_published: target.is_published,
                        unlock_at: toDatetimeLocalValue(target.unlock_at),
                      });
                      setEditorialFormOpen(true);
                    }}
                    onDelete={(target) => void handleDeleteEditorialResource(target)}
                  />
                ))}
              </div>
            )}
        </section>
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

          <section className='panel cp-problem-bank-panel'>
            <div className='panel-title'>
              <div>
                <h2>Published &amp; draft problems ({filteredMentorProblems.length})</h2>
                <p className='sync-note'>
                  Manage weekly challenges, inspect sample/hidden test coverage, or jump into the
                  clean builder to add or edit a problem.
                </p>
              </div>
              <div className='cp-eval-header-actions'>
                <button
                  type='button'
                  className='button secondary small-button'
                  onClick={() => mentorRead.reload()}
                >
                  <RefreshCw size={14} /> Refresh
                </button>
                <button
                  type='button'
                  className='button primary small-button'
                  onClick={() => {
                    resetProblemForm();
                    setTab('create');
                  }}
                >
                  <Plus size={15} /> Create Problem
                </button>
              </div>
            </div>

            {filteredMentorProblems.length === 0
              ? (
                <div className='cp-problem-bank-empty'>
                  <p className='sync-note'>
                    No problems match the current week/search filter.
                  </p>
                  <button
                    type='button'
                    className='button primary small-button'
                    onClick={() => {
                      resetProblemForm();
                      setTab('create');
                    }}
                  >
                    <Plus size={15} /> Create your first problem
                  </button>
                </div>
              )
              : (
                <div className='cp-problem-bank-grid'>
                  {filteredMentorProblems.map((prob) => (
                    <article className='cp-bank-card' key={prob.id}>
                      <div className='cp-bank-card-top'>
                        <div className='admin-announcement-meta'>
                          <span className='cp-problem-code'>{prob.problem_code}</span>
                          <span className='domain-label cp-dsa'>Week {prob.week_number}</span>
                          <span className={`cp-diff diff-${prob.difficulty}`}>
                            {CP_DIFFICULTY_LABELS[prob.difficulty]}
                          </span>
                          {prob.editorial_published && (
                            <span className='cp-topic-pill cp-editorial-badge'>Editorial</span>
                          )}
                          {!prob.is_published && (
                            <span className='status status-pending'>Draft</span>
                          )}
                        </div>
                        <div className='cp-bank-card-actions'>
                          <button
                            type='button'
                            className='button secondary small-button'
                            onClick={() => startEditProblem(prob)}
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

                      <h3 className='cp-bank-card-title'>{prob.title}</h3>

                      {(prob.topic_tags || []).length > 0 && (
                        <div className='cp-inline-tags'>
                          {(prob.topic_tags || []).map((topic) => (
                            <span className='cp-topic-pill' key={topic}>{topic}</span>
                          ))}
                        </div>
                      )}

                      <div className='cp-bank-card-stats'>
                        <span>{prob.sample_test_count ?? 0} sample</span>
                        <span>{prob.hidden_test_count ?? 0} hidden tests</span>
                        <span>{prob.submission_count ?? 0} submissions</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
          </section>
        </div>
      )}

      {activeTab === 'create' && isCpMentor && (
        <div className='cp-create-problem-shell'>
          {mentorRead.error && <ReadError message={mentorRead.error} retry={mentorRead.reload} />}

          <section className='panel cp-create-problem-card'>
            <div className='panel-title'>
              <div>
                <h2>
                  {problemDraft.id
                    ? `Edit problem ${problemDraft.problem_code}`
                    : 'Create coding problem'}
                </h2>
                <p className='sync-note'>
                  Add a concise statement, Week 1 topics, and sample/hidden test cases.
                </p>
              </div>
              <div className='cp-eval-header-actions'>
                {problemDraft.id && (
                  <button
                    type='button'
                    className='button secondary small-button'
                    onClick={resetProblemForm}
                  >
                    <Plus size={14} /> New blank problem
                  </button>
                )}
                <button
                  type='button'
                  className='button secondary small-button'
                  onClick={() => setTab('mentor')}
                >
                  <ArrowLeft size={14} /> Back to Problem Bank
                </button>
              </div>
            </div>

            <div className='cp-importer-box'>
              <div className='cp-importer-head'>
                <strong>Quick import from LeetCode or Codeforces</strong>
                <p className='cp-importer-note'>
                  Paste a LeetCode number/slug (e.g. <code>1</code>, <code>two-sum</code>) or
                  Codeforces code (<code>4A</code>, <code>1999A</code>).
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
              <div className='cp-builder-section'>
                <div className='cp-builder-section-head'>
                  <h3>1. Problem details</h3>
                  <p>Set week track, unique code, topics, and full problem description.</p>
                </div>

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
                      onChange={(e) => {
                        const wk = Number(e.target.value) || 1;
                        setProblemDraft((d) => ({
                          ...d,
                          week_number: wk,
                          difficulty: !d.id && wk === 1 ? 'easy' : d.difficulty,
                        }));
                      }}
                    />
                  </div>
                  <div className='field'>
                    <label htmlFor='cp-mentor-code'>Problem code</label>
                    <input
                      id='cp-mentor-code'
                      type='text'
                      required
                      maxLength={24}
                      placeholder='e.g. W1-A'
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
                    placeholder='e.g. Digit Sum & Divisor Check'
                    value={problemDraft.title}
                    onChange={(e) => setProblemDraft((d) => ({ ...d, title: e.target.value }))}
                  />
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-topics'>Topics (presets or comma-separated)</label>
                  <div className='cp-topic-presets'>
                    {CP_WEEK1_TOPICS.map((topic) => {
                      const active = selectedTopics.some(
                        (t) => t.toLowerCase() === topic.toLowerCase(),
                      );
                      return (
                        <button
                          type='button'
                          key={topic}
                          className={`cp-topic-preset-btn ${active ? 'selected' : ''}`}
                          onClick={() => toggleTopicChip(topic)}
                        >
                          {topic}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    id='cp-mentor-topics'
                    type='text'
                    maxLength={180}
                    placeholder='e.g. Basic Math, Arrays, Strings, Loops'
                    value={topicText}
                    onChange={(e) => setTopicText(e.target.value)}
                  />
                </div>

                <div className='field'>
                  <label htmlFor='cp-mentor-statement'>Problem statement</label>
                  <textarea
                    id='cp-mentor-statement'
                    rows={6}
                    required
                    maxLength={12000}
                    placeholder='Describe the algorithmic problem clearly...'
                    value={problemDraft.statement}
                    onChange={(e) => setProblemDraft((d) => ({ ...d, statement: e.target.value }))}
                  />
                </div>
              </div>

              <div className='cp-test-builder'>
                <div className='cp-test-builder-head'>
                  <div className='cp-test-builder-heading'>
                    <strong className='cp-test-builder-title'>
                      <FlaskConical size={16} />
                      <span>Test Cases ({(problemDraft.test_cases || []).length})</span>
                    </strong>
                    <p className='cp-test-builder-desc'>
                      Sample tests are visible to participants; hidden tests run automatically on the
                      judge backend.
                    </p>
                  </div>
                  <div className='cp-test-builder-actions'>
                    <button
                      type='button'
                      className='button secondary small-button'
                      onClick={() => addDraftTest(false)}
                    >
                      <Plus size={14} /> Add Sample
                    </button>
                    <button
                      type='button'
                      className='button secondary small-button'
                      onClick={() => addDraftTest(true)}
                    >
                      <Lock size={14} /> Add Hidden
                    </button>
                  </div>
                </div>

                {(problemDraft.test_cases || []).map((tc, idx) => {
                  const isHidden = tc.is_hidden !== false;
                  return (
                    <div className='cp-test-row' key={tc.id || `tc-${idx}`}>
                      <div className='cp-test-row-top'>
                        <div className='cp-test-row-badges'>
                          <span className='cp-problem-code'>Test #{idx + 1}</span>
                          <span className={`cp-test-visibility-pill ${isHidden ? 'is-hidden' : 'is-sample'}`}>
                            {isHidden ? 'Hidden · Auto-judge' : 'Sample · Visible'}
                          </span>
                        </div>
                        <div className='cp-test-row-controls'>
                          <label className='cp-checkbox-label'>
                            <input
                              type='checkbox'
                              checked={isHidden}
                              onChange={(e) => updateDraftTest(idx, { is_hidden: e.target.checked })}
                            />
                            <span>Hidden test case</span>
                          </label>
                          <button
                            type='button'
                            className='cp-test-remove-btn'
                            onClick={() => removeDraftTest(idx)}
                            aria-label={`Remove test #${idx + 1}`}
                          >
                            <Trash2 size={14} /> Remove
                          </button>
                        </div>
                      </div>
                      <div className='cp-samples-grid'>
                        <div className='field'>
                          <label>Input (stdin)</label>
                          <textarea
                            className='code-editor'
                            rows={3}
                            placeholder='Paste stdin input for this test...'
                            value={tc.stdin}
                            onChange={(e) => updateDraftTest(idx, { stdin: e.target.value })}
                          />
                        </div>
                        <div className='field'>
                          <label>Expected output (stdout)</label>
                          <textarea
                            className='code-editor'
                            rows={3}
                            placeholder='Expected exact stdout output...'
                            value={tc.expected_output}
                            onChange={(e) => updateDraftTest(idx, { expected_output: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <details
                className='cp-optional-details'
                open={showOptionalFields}
                onToggle={(e) => setShowOptionalFields(e.currentTarget.open)}
              >
                <summary className='cp-optional-summary'>
                  <SlidersHorizontal size={15} />
                  <span>Optional: I/O format, constraints &amp; deadline</span>
                </summary>
                <div className='cp-optional-body'>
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

                  <div className='cp-samples-grid'>
                    <div className='field'>
                      <label htmlFor='cp-mentor-constraints'>
                        Constraints &amp; expected complexity
                      </label>
                      <input
                        id='cp-mentor-constraints'
                        type='text'
                        maxLength={2000}
                        placeholder='e.g. n <= 10^5, target O(n)'
                        value={problemDraft.constraints_text || ''}
                        onChange={(e) =>
                          setProblemDraft((d) => ({ ...d, constraints_text: e.target.value }))}
                      />
                    </div>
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
                  </div>

                  <div className='notice'>
                    Weekly editorials are now published via PDF or Google Docs in the{' '}
                    <button
                      type='button'
                      className='text-link'
                      onClick={() => setTab('editorials')}
                    >
                      Editorial and Resources
                    </button>{' '}
                    tab.
                  </div>
                </div>
              </details>

              <div className='cp-create-footer'>
                <label className='cp-checkbox-label' htmlFor='cp-mentor-published'>
                  <input
                    id='cp-mentor-published'
                    type='checkbox'
                    checked={problemDraft.is_published !== false}
                    onChange={(e) =>
                      setProblemDraft((d) => ({ ...d, is_published: e.target.checked }))}
                  />
                  <span>Published to participants</span>
                </label>

                <div className='admin-announcement-submit'>
                  <button
                    type='button'
                    className='button secondary'
                    onClick={() => {
                      resetProblemForm();
                      setTab('mentor');
                    }}
                  >
                    {problemDraft.id ? 'Cancel edit' : 'Cancel'}
                  </button>
                  <button type='submit' className='button primary' disabled={problemBusy}>
                    <Plus size={16} />
                    {problemBusy
                      ? 'Saving…'
                      : problemDraft.id
                      ? 'Save problem changes'
                      : 'Publish problem'}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {activeTab === 'evaluator' && isCpMentor && (
        <section className='panel cp-mentor-queue-section'>
          <div className='panel-title'>
            <div>
              <h2>Submission evaluation queue ({filteredMentorSubmissions.length})</h2>
              <p className='sync-note'>
                Review auto-judge verdicts (Correctness 0–10) and grade Time Complexity (0–10), Space
                Complexity (0–10), and Overall Structure (0–10).
              </p>
            </div>
            <div className='cp-eval-header-actions'>
              {failedEvaluatableCount > 0 && (
                confirmBulkFinalize
                  ? (
                    <>
                      <button
                        type='button'
                        className='button danger-button small-button'
                        disabled={bulkBusy}
                        onClick={() => void handleBulkFinalizeFailed()}
                      >
                        Confirm finalize {failedEvaluatableCount} failed
                      </button>
                      <button
                        type='button'
                        className='button secondary small-button'
                        disabled={bulkBusy}
                        onClick={() => setConfirmBulkFinalize(false)}
                      >
                        Cancel
                      </button>
                    </>
                  )
                  : (
                    <button
                      type='button'
                      className='button secondary small-button'
                      onClick={() => setConfirmBulkFinalize(true)}
                    >
                      Auto-finalize failed ({failedEvaluatableCount})
                    </button>
                  )
              )}
              <button
                type='button'
                className='button secondary small-button'
                onClick={() => mentorRead.reload()}
              >
                <RefreshCw size={14} /> Refresh queue
              </button>
            </div>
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

              <label htmlFor='cp-queue-verdict' className='sr-only'>Filter submissions by auto-judge verdict</label>
              <select
                id='cp-queue-verdict'
                value={judgeFilter}
                onChange={(e) => setJudgeFilter(e.target.value as JudgeFilter)}
              >
                <option value='all'>All verdicts</option>
                <option value='accepted'>Accepted (All passed)</option>
                <option value='failed'>Failed / Partial tests</option>
                <option value='pending'>Pending / Running</option>
              </select>

              <label htmlFor='cp-queue-status' className='sr-only'>Filter submissions by status</label>
              <select
                id='cp-queue-status'
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'submitted' | 'needs_revision' | 'evaluated')}
              >
                <option value='all'>All review statuses</option>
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
                {(searchQuery ||
                  selectedWeek !== null ||
                  statusFilter !== 'all' ||
                  judgeFilter !== 'all' ||
                  problemFilter !== 'all') && (
                  <button
                    type='button'
                    className='button secondary'
                    onClick={() => {
                      setSearchQuery('');
                      setWeekFilter(null);
                      setStatusFilter('all');
                      setJudgeFilter('all');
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
                      <th>Auto Judge</th>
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
                            <span className={judgeBadgeClass(sub.judge_verdict)}>
                              {formatJudgeSummary(
                                sub.judge_verdict,
                                sub.passed_tests ?? 0,
                                sub.total_tests ?? 0,
                                sub.runtime_ms ?? null,
                              )}
                            </span>
                          </td>
                          <td>{formatDate(sub.updated_at)}</td>
                          <td>
                            <span className={submissionBadgeClass(sub.status)}>
                              {sub.status === 'evaluated' ? 'Evaluated' : STATUS_LABELS[sub.status]}
                            </span>
                          </td>
                          <td className='cp-cell-score'>
                            {sub.status === 'evaluated'
                              ? `${sub.total_score} / 40`
                              : typeof sub.correctness_score === 'number'
                              ? `${sub.correctness_score} corr`
                              : '—'}
                          </td>
                          <td>
                            <div className='cp-queue-actions'>
                              <button
                                type='button'
                                className='button primary small-button'
                                aria-label={`${actionLabel} ${sub.problem_code} for @${sub.username}`}
                                onClick={() => setReviewingSubmissionId(sub.id)}
                              >
                                <Award size={14} /> {actionLabel}
                              </button>
                              {sub.judge_verdict === 'judge_error' && judgeEnabled && (
                                <button
                                  type='button'
                                  className='button secondary small-button'
                                  onClick={() => {
                                    void requeueCpJudge(sub.id)
                                      .then(() => {
                                        notify(`Re-queued ${sub.problem_code}.`);
                                        mentorRead.reload();
                                      })
                                      .catch((e) => notify(e.message));
                                  }}
                                >
                                  Re-run
                                </button>
                              )}
                            </div>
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
            judgeEnabled={judgeEnabled}
            onGraded={() => {
              setReviewingSubmissionId('');
              mentorRead.reload();
              arenaRead.reload();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
