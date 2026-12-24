export type DomainId = 'web-dev' | 'cp-dsa' | 'ai-ml';

const DOMAIN_TEAM_SLUGS: Record<DomainId, string> = {
  'web-dev': 'web-game-dev-mentors',
  'cp-dsa': 'cp-dsa-mentors',
  'ai-ml': 'ai-ml-mentors',
};

export function teamSlugForDomain(domainId: DomainId | string): string {
  return DOMAIN_TEAM_SLUGS[domainId as DomainId] || `${domainId}-mentors`;
}
export type ProjectStatus = 'pending' | 'changes_requested' | 'approved' | 'rejected';
export type ProjectSourceType = 'org_slot' | 'mentor_personal';
export type ReviewDecision = Exclude<ProjectStatus, 'pending'>;
export type Role = 'participant' | 'mentor' | 'admin';
export type PortalView = 'mentor' | 'contributor';
export type ResourcePlanId = 'basic' | 'ai-ml' | 'web-dev';
export type ResourceProgressStatus = 'not_started' | 'in_progress' | 'completed';
export type ResourceProofKind = 'none' | 'drive' | 'transcript';
export interface TranscriptSummary {
  found: boolean;
  error?: string;
  user_name?: string;
  total_modules?: number;
  total_paths?: number;
  total_minutes?: number;
  sample_modules?: string[];
}
export interface ResourceProgress {
  id?: string;
  user_id: string;
  plan_id: ResourcePlanId;
  status: ResourceProgressStatus;
  transcript_url: string;
  has_proof?: boolean;
  verified: boolean;
  verified_at?: string | null;
  review_note?: string;
  updated_at: string;
}
export interface AdminResourceSubmission extends ResourceProgress {
  username: string;
  display_name: string;
  avatar_url: string;
  proof_kind?: ResourceProofKind;
  drive_file_id?: string;
  drive_preview_url?: string;
  learn_share_id?: string;
  duplicate_with?: string[];
  transcript_summary?: TranscriptSummary | null;
}
export interface DailyContribution {
  date: string;
  count: number;
}
export interface Domain {
  id: DomainId;
  name: string;
  biome: string;
  description: string;
  capacity: number;
  approved_projects?: number;
  mentor_projects?: number;
  open_slots?: number;
  booked_slots?: number;
}
export interface Profile {
  id: string;
  github_id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  bio: string;
}
export interface Project {
  id: string;
  owner_id: string | null;
  github_repo_id: number;
  github_owner_id: number;
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  title: string;
  description: string;
  domain_id: DomainId;
  tech_stack: string[];
  help_needed: string;
  deployment_url: string;
  thumbnail_url?: string;
  source_type?: ProjectSourceType;
  slot_id?: string | null;
  slot_number?: number | null;
  mentor_id?: string | null;
  mentor_username?: string;
  mentor_display_name?: string;
  mentor_avatar_url?: string;
  status: ProjectStatus;
  created_at: string;
  approved_at: string | null;
  last_synced_at: string | null;
  last_sync_error: string | null;
  stars_count?: number | null;
  open_issues_count?: number | null;
  has_issues?: boolean | null;
  metadata_synced_at?: string | null;
  metadata_sync_error?: string | null;
  merged_prs?: number;
  contributors_count?: number;
  owner_avatar_url?: string;
  owner_username?: string;
  owner_display_name?: string;
}
export interface ProjectReview {
  id: string;
  project_id: string;
  reviewer_id: string;
  decision: ReviewDecision;
  feedback: string;
  created_at: string;
}
export interface Contribution {
  id: string;
  project_id: string;
  github_repo_id: number;
  pr_number: number;
  github_user_id: number;
  author_login: string;
  author_avatar: string;
  title: string;
  html_url: string;
  merged_at: string;
  quality_score?: number | null;
  quality_feedback?: string;
  quality_scored_at?: string | null;
  quality_scored_by?: string | null;
}
export interface ContributionSummary {
  github_id: number;
  username: string;
  merged_prs: number;
  projects_count: number;
  quality_score?: number;
  scored_prs?: number;
  avg_quality?: number | null;
}
export interface CampSettings {
  id: boolean;
  name: string;
  starts_at: string;
  ends_at: string | null;
  registration_open: boolean;
}
export interface MentorAssignment {
  user_id: string;
  domain_id: DomainId;
  github_team_slug?: string;
  github_access_state?: 'not_synced' | 'pending' | 'active' | 'failed';
  github_access_repos?: number;
  github_access_error?: string | null;
  github_synced_at?: string | null;
}
export interface UserRole {
  user_id: string;
  role: 'mentor' | 'admin';
}
export interface SlotDuplicateConflict {
  kind: 'already_booked' | 'multiple_open_primary' | 'duplicate_open';
  primary_repo: string;
  primary_pr_number: number | null;
  duplicate_repos?: string[];
}
export interface SlotOpenPullRequest {
  number: number;
  title: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  user_id?: number | null;
  user_login: string;
  user_avatar: string;
  is_slot_allocation: boolean;
  duplicate_slot_conflict?: SlotDuplicateConflict | null;
  parsed?: {
    title: string;
    description: string;
    tech_stack: string[];
    help_needed: string;
    thumbnail_url: string;
  };
}
export interface DomainSlot {
  id: string;
  domain_id: DomainId;
  slot_number: number;
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  github_repo_id: number | null;
  status: 'open' | 'booked';
  booked_project_id: string | null;
  booked_by_user_id: string | null;
  booked_by_github_id: number | null;
  booked_by_login: string;
  booked_pr_number: number | null;
  booked_at: string | null;
  maintainer_granted_at: string | null;
  open_prs?: SlotOpenPullRequest[];
}
export interface DomainMentorInfo {
  user_id: string;
  domain_id: DomainId;
  username: string;
  display_name: string;
  avatar_url: string;
  github_team_slug?: string;
  github_access_state?: string;
  github_access_repos?: number;
}
export interface OpenSlotPr {
  slot_id: string;
  domain_id: DomainId;
  slot_number: number;
  repo_name: string;
  pr_number: number;
  title: string;
  html_url: string;
  created_at: string;
  is_slot_allocation: boolean;
}
export interface OpenContributionPr {
  project_id: string;
  project_title: string;
  domain_id: DomainId;
  pr_number: number;
  title: string;
  html_url: string;
  created_at: string;
}
export interface MentorRepoOpenPr {
  repo_kind: 'open_slot' | 'booked_slot' | 'mentor_personal';
  slot_id?: string;
  slot_number?: number | null;
  project_id?: string;
  project_title?: string;
  domain_id: DomainId;
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  pr_number: number;
  title: string;
  html_url: string;
  created_at: string;
  updated_at?: string;
  user_id?: number | null;
  user_login: string;
  user_avatar?: string;
  is_slot_allocation: boolean;
  duplicate_slot_conflict?: SlotDuplicateConflict | null;
}
export interface MentorRepoOpenIssue {
  repo_kind: 'open_slot' | 'booked_slot' | 'mentor_personal';
  slot_id?: string;
  slot_number?: number | null;
  project_id?: string;
  project_title?: string;
  domain_id: DomainId;
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  issue_number: number;
  title: string;
  html_url: string;
  created_at: string;
  updated_at?: string;
  user_login: string;
  labels: string[];
}
export interface MentorTokenRequiredRepo {
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  reason: string;
}
export type AnnouncementCategory = 'update' | 'important' | 'round' | 'deadline';
export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  link_url: string;
  link_label: string;
  pinned: boolean;
  is_active: boolean;
  author_username?: string;
  created_at: string;
  updated_at: string;
}
export interface AnnouncementInput {
  id?: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  link_url?: string;
  link_label?: string;
  pinned?: boolean;
  is_active?: boolean;
}
export interface CampData {
  domains: Domain[];
  projects: Project[];
  profiles: Profile[];
  reviews: ProjectReview[];
  contributions: Contribution[];
  mentors: MentorAssignment[];
  roles: UserRole[];
  slots?: DomainSlot[];
  resource_progress?: ResourceProgress[];
  announcements?: Announcement[];
  cp_problems?: CpProblem[];
  cp_editorial_resources?: CpEditorialResource[];
  cp_submissions?: CpSubmission[];
  settings: CampSettings;
}
export interface ProposalInput {
  id?: string;
  repo_url: string;
  title: string;
  description: string;
  domain_id: DomainId;
  tech_stack: string[];
  help_needed: string;
  deployment_url: string;
  thumbnail_url?: string;
}
export interface GitHubRepoOpenIssue {
  number: number;
  title: string;
  html_url: string;
  labels: string[];
  body_preview?: string;
  comments?: number;
  created_at?: string;
  updated_at?: string;
  user_login?: string;
}
export interface ChallengeProjectItem {
  project: Project;
  open_issues: GitHubRepoOpenIssue[];
  issues_error?: string;
}
export interface ChallengesResult {
  items: ChallengeProjectItem[];
  total_issues: number;
}
export interface InspectedRepoDetails {
  repo_url: string;
  owner_login: string;
  owner_id: number;
  repo_name: string;
  private: boolean;
  archived: boolean;
  disabled: boolean;
  title: string;
  description: string;
  tech_stack: string[];
  deployment_url: string;
  thumbnail_url: string;
  open_issues: GitHubRepoOpenIssue[];
  help_needed_suggestion: string;
}
export interface AddMentorProjectOptions {
  create_issue?: boolean;
  issue_title?: string;
}
export interface AddMentorProjectResult {
  project_id?: string;
  created_issue?: { number: number; html_url: string; title: string };
  issue_prefill_url?: string;
}
export interface SyncHealth {
  last_complete_sync_at: string | null;
  last_run_at: string | null;
  pending_projects: number;
  failed_projects: number;
  metadata_pending_projects: number;
  metadata_failed_projects: number;
}
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  technologies?: string[];
  all_projects?: number;
}
export interface HomeSummary {
  domains: Domain[];
  settings: CampSettings;
  mentors: Profile[];
  domain_mentors?: DomainMentorInfo[];
  slots?: DomainSlot[];
  announcements?: Announcement[];
  stats: {
    approved_projects: number;
    mentor_projects?: number;
    merged_prs: number;
    available_slots: number;
  };
  sync: SyncHealth;
}
export interface Activity extends Contribution {
  project_title: string;
  domain_id: DomainId;
}
export interface LeaderboardEntry extends ContributionSummary {
  rank: number;
  profile_id: string;
  display_name: string;
  avatar_url: string;
  global_merged_prs: number;
  global_projects_count: number;
  global_quality_score?: number;
  global_scored_prs?: number;
  global_avg_quality?: number | null;
  correctness_score?: number;
  time_score?: number;
  space_score?: number;
  structure_score?: number;
}
export interface LeaderboardResult extends PageResult<LeaderboardEntry> {
  stats: {
    merged_prs: number;
    quality_score?: number;
    scored_prs?: number;
    contributors: number;
    projects: number;
  };
  sync: SyncHealth;
}
export interface ProjectCommit {
  sha: string;
  short_sha: string;
  message: string;
  author_login: string;
  author_name: string;
  author_avatar?: string;
  committed_at: string;
  html_url: string;
}
export interface ProjectDetailsResult {
  project: Project | null;
  contributions: Activity[];
  commits?: ProjectCommit[];
  open_issues?: GitHubRepoOpenIssue[];
  total: number;
  page: number;
  page_size: number;
}
export interface ContributorResult {
  profile: Profile | null;
  registered: boolean;
  summary: ContributionSummary;
  contributions: Activity[];
  daily_contributions?: DailyContribution[];
  resource_progress?: ResourceProgress[];
  total: number;
  page: number;
  page_size: number;
}
export interface MentorDashboardSlot {
  id?: string;
  status?: 'open' | 'booked';
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  slot_number: number;
  booked_project_id?: string | null;
  booked_by_login?: string;
  booked_project_title?: string;
}
export interface MentorDashboardAssignment extends MentorAssignment {
  domain_name: string;
  slots: MentorDashboardSlot[];
}
export interface MentorMergedPr {
  id: string;
  project_id: string;
  project_title: string;
  domain_id: DomainId;
  repo_owner: string;
  repo_name: string;
  repo_url: string;
  source_type?: ProjectSourceType;
  pr_number: number;
  github_user_id: number;
  author_login: string;
  author_avatar: string;
  title: string;
  html_url: string;
  merged_at: string;
  quality_score?: number | null;
  quality_feedback?: string;
  quality_scored_at?: string | null;
}
export interface DashboardResult {
  projects: Project[];
  mentored_projects?: Project[];
  mentor_merged_prs?: MentorMergedPr[];
  reviews: ProjectReview[];
  contributions: Activity[];
  daily_contributions?: DailyContribution[];
  mentor_daily_contributions?: DailyContribution[];
  camp_daily_contributions?: DailyContribution[];
  mentor_assignments?: MentorDashboardAssignment[];
  mentor_open_prs?: MentorRepoOpenPr[];
  mentor_open_issues?: MentorRepoOpenIssue[];
  mentor_token_required_repos?: MentorTokenRequiredRepo[];
  resource_progress?: ResourceProgress[];
  open_slot_prs?: OpenSlotPr[];
  open_contributions?: OpenContributionPr[];
  summary: ContributionSummary;
  total: number;
  page: number;
  page_size: number;
}
export interface ReviewResult {
  projects: Project[];
  domains: Domain[];
  slots?: DomainSlot[];
  repo_open_prs?: MentorRepoOpenPr[];
  repo_open_issues?: MentorRepoOpenIssue[];
  mentor_token_required_repos?: MentorTokenRequiredRepo[];
  total: number;
  page: number;
  page_size: number;
}
export interface SyncRun {
  id: string;
  started_at: string;
  completed_at: string | null;
  status: string;
  projects_checked: number;
  failed_projects: number;
}
export interface AuditRecord {
  id: string;
  actor_id: string | null;
  actor_username?: string;
  action: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}
export interface AdminResult {
  projects: Project[];
  profiles: Profile[];
  mentor_profiles: Profile[];
  domains: Domain[];
  mentors: MentorAssignment[];
  slots?: DomainSlot[];
  announcements?: Announcement[];
  resource_submissions?: AdminResourceSubmission[];
  settings: CampSettings;
  sync_runs: SyncRun[];
  audit_logs: AuditRecord[];
  total_profiles: number;
  total_audit_logs: number;
  page: number;
  page_size: number;
  sync: SyncHealth;
}
export type CpLanguage =
  | 'cpp'
  | 'c'
  | 'python'
  | 'java'
  | 'javascript'
  | 'typescript'
  | 'go'
  | 'rust';

export type CpDifficulty = 'easy' | 'medium' | 'hard';
export type CpSubmissionStatus = 'submitted' | 'evaluated' | 'needs_revision';
export type CpJudgeVerdict =
  | 'pending'
  | 'running'
  | 'accepted'
  | 'wrong_answer'
  | 'tle'
  | 'mle'
  | 'runtime_error'
  | 'compile_error'
  | 'judge_error'
  | 'no_tests';

export interface CpTestCase {
  id?: string;
  ordinal?: number;
  stdin: string;
  expected_output: string;
  is_hidden: boolean;
  time_limit_ms?: number;
  memory_limit_mb?: number;
}

export interface CpSampleTestOutcome {
  ordinal: number;
  is_hidden: boolean;
  verdict: string;
  passed: boolean;
  runtime_ms: number | null;
  memory_kb: number | null;
  actual_output?: string;
  stdin?: string;
  expected_output?: string;
  error?: string;
}

export interface CpSampleRunResult {
  verdict: CpJudgeVerdict;
  passed_tests: number;
  total_tests: number;
  correctness_score: number | null;
  runtime_ms: number | null;
  memory_kb: number | null;
  message: string;
  sample_results: CpSampleTestOutcome[];
}

export interface CpProblem {
  id: string;
  week_number: number;
  problem_code: string;
  title: string;
  difficulty: CpDifficulty;
  topic_tags?: string[];
  statement: string;
  input_format: string;
  output_format: string;
  constraints_text: string;
  sample_input: string;
  sample_output: string;
  additional_requirements: string;
  deadline_at: string | null;
  is_published: boolean;
  editorial_md?: string;
  editorial_published?: boolean;
  editorial_unlock_at?: string | null;
  editorial_is_unlocked?: boolean;
  sample_test_count?: number;
  hidden_test_count?: number;
  sample_tests?: CpTestCase[];
  test_cases?: CpTestCase[];
  created_by?: string | null;
  author_username?: string;
  submission_count?: number;
  evaluated_count?: number;
  created_at: string;
  updated_at: string;
}

export interface CpSubmission {
  id: string;
  problem_id: string;
  user_id: string;
  language: CpLanguage;
  source_code: string;
  program_output?: string;
  claimed_time_complexity: string;
  claimed_space_complexity: string;
  approach_notes: string;
  screenshot_urls?: string[];
  correctness_score?: number | null;
  time_complexity_score: number | null;
  space_complexity_score: number | null;
  structure_score: number | null;
  total_score: number;
  judge_verdict?: CpJudgeVerdict;
  passed_tests?: number;
  total_tests?: number;
  runtime_ms?: number | null;
  memory_kb?: number | null;
  judge_message?: string;
  judge_queued_at?: string | null;
  judge_completed_at?: string | null;
  mentor_feedback: string;
  status: CpSubmissionStatus;
  evaluated_by?: string | null;
  evaluated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CpStandingRow {
  profile_id: string;
  github_id: number;
  username: string;
  display_name: string;
  avatar_url: string;
  solved_count: number;
  correctness_score: number;
  time_score: number;
  space_score: number;
  structure_score: number;
  total_score: number;
  avg_score: number | null;
  problem_scores: Record<string, number>;
  rank: number;
}

export type CpEditorialKind = 'pdf' | 'doc' | 'link';

export interface CpEditorialResource {
  id: string;
  week_number: number;
  title: string;
  description: string;
  resource_kind: CpEditorialKind;
  resource_url: string;
  file_name: string;
  is_published: boolean;
  unlock_at: string | null;
  is_unlocked?: boolean;
  created_by?: string | null;
  author_username?: string;
  created_at: string;
  updated_at: string;
}

export interface CpEditorialResourceInput {
  id?: string | null;
  week_number: number;
  title: string;
  description?: string;
  resource_kind: CpEditorialKind;
  resource_url: string;
  file_name?: string;
  is_published?: boolean;
  unlock_at?: string | null;
}

export interface CpArenaResult {
  problems: CpProblem[];
  editorial_resources?: CpEditorialResource[];
  my_submissions: CpSubmission[];
  standings: CpStandingRow[];
  is_cp_mentor: boolean;
  judge_enabled?: boolean;
  judge_provider?: string;
}

export interface CpMentorSubmission extends CpSubmission {
  username: string;
  display_name: string;
  avatar_url: string;
  week_number: number;
  problem_code: string;
  problem_title: string;
  evaluated_by_username?: string;
}

export interface CpMentorQueueResult {
  problems: CpProblem[];
  editorial_resources?: CpEditorialResource[];
  submissions: CpMentorSubmission[];
  standings: CpStandingRow[];
  judge_enabled?: boolean;
  judge_provider?: string;
}

export interface CpProblemInput {
  id?: string | null;
  week_number: number;
  problem_code: string;
  title: string;
  difficulty: CpDifficulty;
  topic_tags?: string[];
  statement: string;
  input_format?: string;
  output_format?: string;
  constraints_text?: string;
  sample_input?: string;
  sample_output?: string;
  additional_requirements?: string;
  deadline_at?: string | null;
  is_published?: boolean;
  editorial_md?: string;
  editorial_published?: boolean;
  editorial_unlock_at?: string | null;
  test_cases?: CpTestCase[];
}

export interface CpSubmissionInput {
  problem_id: string;
  language: CpLanguage;
  source_code: string;
  claimed_time_complexity?: string;
  claimed_space_complexity?: string;
  approach_notes?: string;
}

export interface CpGradeInput {
  submission_id: string;
  correctness_score?: number | null;
  time_complexity_score: number;
  space_complexity_score: number;
  structure_score: number;
  mentor_feedback?: string;
  status?: 'evaluated' | 'needs_revision';
}

export type CpImportPlatform = 'auto' | 'leetcode' | 'codeforces';

export interface CpImportedProblem {
  platform: 'leetcode' | 'codeforces';
  problem_code: string;
  title: string;
  difficulty: CpDifficulty;
  statement: string;
  input_format: string;
  output_format: string;
  constraints_text: string;
  sample_input: string;
  sample_output: string;
  source_url: string;
  tags: string[];
  partial: boolean;
  warning: string;
}

export interface ReadResults {
  get_home_summary: HomeSummary;
  list_projects: PageResult<Project>;
  list_challenges: ChallengesResult;
  get_project_details: ProjectDetailsResult;
  get_leaderboard: LeaderboardResult;
  get_contributor: ContributorResult;
  get_my_dashboard: DashboardResult;
  list_review_proposals: ReviewResult;
  get_admin_overview: AdminResult;
  get_cp_arena: CpArenaResult;
  get_cp_mentor_queue: CpMentorQueueResult;
}
