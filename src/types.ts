export type DomainId = 'game-dev' | 'web-dev' | 'ai-ml';
export type ProjectStatus = 'pending' | 'changes_requested' | 'approved' | 'rejected';
export type ReviewDecision = Exclude<ProjectStatus, 'pending'>;
export type Role = 'participant' | 'mentor' | 'admin';
export interface Domain {
  id: DomainId;
  name: string;
  biome: string;
  description: string;
  capacity: number;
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
  owner_id: string;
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
  status: ProjectStatus;
  created_at: string;
  approved_at: string | null;
  last_synced_at: string | null;
  last_sync_error: string | null;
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
}
export interface ContributionSummary {
  github_id: number;
  username: string;
  merged_prs: number;
  projects_count: number;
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
}
export interface UserRole {
  user_id: string;
  role: 'mentor' | 'admin';
}
export interface CampData {
  domains: Domain[];
  projects: Project[];
  profiles: Profile[];
  reviews: ProjectReview[];
  contributions: Contribution[];
  mentors: MentorAssignment[];
  roles: UserRole[];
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
}
