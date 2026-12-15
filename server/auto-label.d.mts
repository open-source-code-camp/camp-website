export declare const SLOT_ALLOCATION_LABEL: string;
export declare const SLOT_PR_TEMPLATE_CONTENT: string;
export declare const MENTOR_PR_TEMPLATE_CONTENT: string;
export declare const AUTO_LABEL_WORKFLOW_CONTENT: string;
export declare const MENTOR_AUTO_LABEL_WORKFLOW_CONTENT: string;

export declare function buildAutoLabelWorkflowContent(options?: {
  workflowName?: string;
}): string;

export declare function buildGitHubNewFileUrl(options: {
  owner: string;
  repo: string;
  branch?: string;
  filename: string;
  value: string;
}): string;

export declare function isGenericCommitTitle(title: string): boolean;
export declare function formatRepoSlugTitle(repoName: string): string;
export declare function hasGitHubSlotLabel(pull: unknown): boolean;
export declare function hasSlotAllocationLabel(pull: unknown): boolean;
export declare function parseProposalFromPull(
  pull: unknown,
  fallbackRepoName?: string,
): {
  title: string;
  description: string;
  tech_stack: string[];
  help_needed: string;
  thumbnail_url: string;
  has_custom_title: boolean;
  has_custom_description: boolean;
  has_custom_tech: boolean;
  has_custom_help: boolean;
};

export interface SlotDuplicateConflict {
  kind: 'already_booked' | 'multiple_open_primary' | 'duplicate_open';
  primary_repo: string;
  primary_pr_number: number | null;
  duplicate_repos?: string[];
}

export declare function slotAuthorKey(userId: unknown, userLogin: unknown): string;
export declare function analyzeDomainSlotPrConflicts(input: {
  domainSlots?: readonly object[];
  openPrsBySlotId?: ReadonlyMap<string, readonly object[]>;
}): Map<string, SlotDuplicateConflict>;
