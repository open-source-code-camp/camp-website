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
};
