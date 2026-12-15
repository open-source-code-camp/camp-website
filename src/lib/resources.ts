import type { DomainId, ResourcePlanId, ResourceProgress } from '../types';
import {
  drivePreviewImageUrl,
  extractGoogleDriveFileId,
  extractLearnTranscriptInfo,
  parseResourceProofUrl,
  validateResourceProofInput,
} from '../../server/resource-proof.mjs';

export {
  drivePreviewImageUrl,
  extractGoogleDriveFileId,
  extractLearnTranscriptInfo,
  parseResourceProofUrl,
  validateResourceProofInput,
};

export interface ResourcePlan {
  id: ResourcePlanId;
  title: string;
  trackLabel: string;
  mandatory: boolean;
  domainId: DomainId | 'all';
  description: string;
  url: string;
}

export const MICROSOFT_LEARN_PLANS: ResourcePlan[] = [
  {
    id: 'basic',
    title: 'Basic Foundation Plan',
    trackLabel: 'All Tracks · Certificate Prerequisite',
    mandatory: true,
    domainId: 'all',
    description:
      'Mandatory baseline plan for all participants (including Web & Game Dev, AI & ML, and CP & DSA). Complete this plan to qualify for the co-branded Microsoft SA × ABV-IIITM IEEE Student Branch certificate.',
    url:
      'https://learn.microsoft.com/en-us/plans/p0wyizt710r24r?tab=tab-created&sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
  },
  {
    id: 'ai-ml',
    title: 'AI & Machine Learning Track',
    trackLabel: 'AI & Machine Learning',
    mandatory: false,
    domainId: 'ai-ml',
    description:
      'Curated Microsoft Learn modules covering applied machine learning, generative AI workflows, and intelligent app engineering for the AI & ML domain.',
    url:
      'https://learn.microsoft.com/en-us/plans/kk2ga2t3jgqx4y?tab=tab-created&sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
  },
  {
    id: 'web-dev',
    title: 'Web Development Track',
    trackLabel: 'Web & Game Development',
    mandatory: false,
    domainId: 'web-dev',
    description:
      'Structured Microsoft Learn path for modern frontend, full-stack web engineering, APIs, and interactive browser experiences.',
    url:
      'https://learn.microsoft.com/en-us/plans/xkmyaptkzx1yx5?sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
  },
];

export function resourceStatusLabel(entry?: ResourceProgress): {
  label: string;
  tone: 'approved' | 'pending' | 'changes_requested';
} {
  if (entry?.verified) return { label: 'Verified for certificate', tone: 'approved' };
  if (entry?.status === 'completed') return { label: 'Completed · awaiting check', tone: 'pending' };
  if (entry?.status === 'in_progress') return { label: 'In progress', tone: 'pending' };
  return { label: 'Not started', tone: 'changes_requested' };
}

export function isValidLearnUrl(value: string): boolean {
  return parseResourceProofUrl(value).ok;
}
