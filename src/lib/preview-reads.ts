import { type Activity, type AdminResourceSubmission, type CampData, type Profile, type ReadResults, type Role, type SyncHealth, teamSlugForDomain } from '../types';
import { analyzeDomainSlotPrConflicts } from '../../server/auto-label.mjs';
import { parseResourceProofUrl } from './resources';
import { rankAt, slotsUsed, summarize } from './rules';

export const emptySync: SyncHealth = {
  last_complete_sync_at: null,
  last_run_at: null,
  pending_projects: 0,
  failed_projects: 0,
  metadata_pending_projects: 0,
  metadata_failed_projects: 0,
};

function fallbackPreviewChallengeProject() {
  return {
    id: 'medbrief',
    title: 'MedBrief',
    domain_id: 'ai-ml' as const,
    description:
      'Maternal health platform connecting expectant mothers and clinicians: pre-visit check-ins, OCR-powered lab report extraction, trend charts, and triage workflows.',
    tech_stack: ['React', 'Express', 'Supabase', 'PaddleOCR'],
    help_needed: 'Pick any open issue and submit a clean pull request targeting master.',
    owner_id: 'demo-user-4',
    github_repo_id: 809001,
    github_owner_id: 900004,
    repo_owner: 'Jayant-Chaudhary',
    repo_name: 'medBrief',
    repo_url: 'https://github.com/Jayant-Chaudhary/medBrief',
    deployment_url: 'https://health-on-project.vercel.app',
    thumbnail_url: '',
    source_type: 'mentor_personal' as const,
    mentor_id: 'demo-user-4',
    status: 'approved' as const,
    created_at: '2026-11-30T10:00:00Z',
    approved_at: '2026-11-30T10:00:00Z',
    last_synced_at: null,
    last_sync_error: null,
    stars_count: 2,
    open_issues_count: 4,
    has_issues: true,
    metadata_synced_at: null,
    metadata_sync_error: null,
    owner_username: 'camp-mentor',
    owner_display_name: 'Camp Mentor',
    owner_avatar_url: '',
    mentor_username: 'camp-mentor',
    mentor_display_name: 'Camp Mentor',
    mentor_avatar_url: '',
    merged_prs: 0,
    contributors_count: 0,
  };
}

function previewChallengeIssuesFor(p: { repo_name: string; repo_url: string; repo_owner: string; title: string; help_needed: string; created_at: string }) {
  if (p.repo_name.toLowerCase() === 'medbrief') {
    return [
      {
        number: 8,
        title: '[Feature Parity] Bring the Patient Web App up to parity with the Android Mobile App',
        html_url: `${p.repo_url}/issues/8`,
        labels: ['enhancement', 'help wanted'],
        body_preview:
          'Align patient web pages with Android features across check-ins, anonymous community, audio recording, and lab previews.',
        user_login: p.repo_owner,
        created_at: p.created_at,
      },
      {
        number: 7,
        title: '[Feature Proposal] Add new privacy-safe features to the Community section',
        html_url: `${p.repo_url}/issues/7`,
        labels: ['enhancement', 'help wanted', 'good first issue'],
        body_preview:
          'Propose and build privacy-safe, maternal-health-friendly features in the anonymous community feed without diagnostic claims.',
        user_login: p.repo_owner,
        created_at: p.created_at,
      },
      {
        number: 6,
        title: '[Performance] Optimize Community loading speed and smooth out UI interactions',
        html_url: `${p.repo_url}/issues/6`,
        labels: ['enhancement', 'help wanted'],
        body_preview:
          'Profile and cut latency across community database queries and feed transitions without weakening identity isolation.',
        user_login: p.repo_owner,
        created_at: p.created_at,
      },
      {
        number: 5,
        title: '[Bug] In-app assistant automation loses track of workflow state and current step',
        html_url: `${p.repo_url}/issues/5`,
        labels: ['bug', 'help wanted'],
        body_preview:
          'Preserve structured step state across rounds, retries, and navigation so in-app assistant workflows resume accurately.',
        user_login: p.repo_owner,
        created_at: p.created_at,
      },
    ];
  }
  return [
    {
      number: 1,
      title: 'Add starter documentation & tests',
      html_url: `${p.repo_url}/issues/1`,
      labels: ['good first issue'],
      body_preview: p.help_needed || 'Pick up this issue, open a pull request, and link Closes #1.',
      user_login: p.repo_owner,
      created_at: p.created_at,
    },
  ];
}
export function previewRead<N extends keyof ReadResults>(
  name: N,
  args: Record<string, unknown>,
  data: CampData,
  user: Profile | null,
  role: Role,
): ReadResults[N] {
  const approved = data.projects.filter((p) => p.status === 'approved');
  const eligible: Activity[] = data.contributions.filter((c) => {
    const p = approved.find((p) => p.id === c.project_id);
    return p && !c.author_login.toLowerCase().endsWith('[bot]') &&
      Date.parse(c.merged_at) >=
        Math.max(Date.parse(p.approved_at!), Date.parse(data.settings.starts_at)) &&
      (!data.settings.ends_at || Date.parse(c.merged_at) <= Date.parse(data.settings.ends_at));
  }).map((c) => {
    const p = approved.find((p) => p.id === c.project_id)!;
    const profile = data.profiles.find((p) => p.github_id === c.github_user_id);
    return {
      ...c,
      author_login: profile?.username ?? c.author_login,
      author_avatar: profile?.avatar_url || c.author_avatar,
      project_title: p.title,
      domain_id: p.domain_id,
    };
  });
  const projects = data.projects.map((p) => {
    const ownerProfile = data.profiles.find((profile) => profile.id === p.owner_id);
    const mentorProfile = data.profiles.find((profile) => profile.id === p.mentor_id);
    return {
      ...p,
      merged_prs: eligible.filter((c) => c.project_id === p.id).length,
      contributors_count:
        new Set(eligible.filter((c) => c.project_id === p.id).map((c) => c.github_user_id)).size,
      owner_avatar_url: ownerProfile?.avatar_url || '',
      owner_username: ownerProfile?.username || p.repo_owner,
      owner_display_name: ownerProfile?.display_name || ownerProfile?.username || p.repo_owner,
      mentor_username: mentorProfile?.username || '',
      mentor_display_name: mentorProfile?.display_name || mentorProfile?.username || '',
      mentor_avatar_url: mentorProfile?.avatar_url || '',
    };
  });
  const slots = data.slots || [];
  const domains = data.domains.map((d) => ({
    ...d,
    approved_projects: slotsUsed(data.projects, d.id),
    mentor_projects: data.projects.filter(
      (p) => p.domain_id === d.id && p.status === 'approved' && p.source_type === 'mentor_personal',
    ).length,
    open_slots: slots.filter((s) => s.domain_id === d.id && s.status === 'open').length,
    booked_slots: slots.filter((s) => s.domain_id === d.id && s.status === 'booked').length,
  }));
  const domain_mentors = data.mentors.map((m) => {
    const profile = data.profiles.find((p) => p.id === m.user_id);
    return {
      user_id: m.user_id,
      domain_id: m.domain_id,
      username: profile?.username || 'mentor',
      display_name: profile?.display_name || profile?.username || 'Mentor',
      avatar_url: profile?.avatar_url || '',
    };
  });
  const page = Math.max(1, Number(args.p_page) || 1),
    size = Math.max(1, Math.min(50, Number(args.p_page_size) || 25));
  const paged = <T>(rows: T[]) => ({
    items: rows.slice((page - 1) * size, page * size),
    total: rows.length,
    page,
    page_size: size,
  });
  const summaryFor = (id: number, username: string) =>
    summarize(eligible).find((s) => s.github_id === id) ??
      { github_id: id, username, merged_prs: 0, projects_count: 0, quality_score: 0, scored_prs: 0, avg_quality: null };
  let result: unknown;
  switch (name) {
    case 'get_home_summary': {
      const announcements = [...(data.announcements || [])]
        .filter((a) => a.is_active)
        .sort((a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          b.created_at.localeCompare(a.created_at) ||
          a.id.localeCompare(b.id)
        );
      result = {
        domains,
        settings: data.settings,
        mentors: data.profiles.filter((p) => data.mentors.some((m) => m.user_id === p.id)),
        domain_mentors,
        slots,
        announcements,
        stats: {
          approved_projects: approved.length,
          mentor_projects: approved.filter((p) => p.source_type === 'mentor_personal').length,
          merged_prs: eligible.length,
          available_slots: domains.reduce(
            (sum, d) => sum + Math.max(0, d.capacity - d.approved_projects),
            0,
          ),
        },
        sync: emptySync,
      };
      break;
    }
    case 'list_projects': {
      const search = String(args.p_search || '').toLowerCase();
      result = {
        ...paged(
          projects.filter((p) =>
            p.status === 'approved' && (!args.p_domain || p.domain_id === args.p_domain) &&
            (!args.p_technology || p.tech_stack.includes(String(args.p_technology))) &&
            `${p.title} ${p.description} ${p.tech_stack.join(' ')} ${p.help_needed}`.toLowerCase()
              .includes(search)
          ).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)),
        ),
        all_projects: approved.length,
        technologies: [...new Set(approved.flatMap((p) => p.tech_stack))].sort(),
      };
      break;
    }
    case 'list_challenges': {
      const domainFilter = ['web-dev', 'cp-dsa', 'ai-ml'].includes(String(args.p_domain || ''))
        ? String(args.p_domain)
        : '';
      const search = typeof args.p_search === 'string'
        ? args.p_search.trim().toLowerCase()
        : '';
      const rawPersonal = projects.filter(
        (p) => p.status === 'approved' && p.source_type === 'mentor_personal',
      );
      const challengePool = rawPersonal.length > 0 ? rawPersonal : [fallbackPreviewChallengeProject()];

      const challengeItems = challengePool
        .filter((p) => !domainFilter || p.domain_id === domainFilter)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id))
        .map((project) => {
          const open_issues = previewChallengeIssuesFor(project);
          return {
            project: {
              ...project,
              open_issues_count: open_issues.length,
            },
            open_issues,
          };
        });

      const filtered = search
        ? challengeItems
          .map((entry) => {
            const p = entry.project;
            const repoMatches = `${p.title} ${p.description} ${p.repo_owner} ${p.repo_name} ${p.tech_stack.join(' ')} ${p.help_needed}`
              .toLowerCase()
              .includes(search);
            const matchingIssues = entry.open_issues.filter((issue) =>
              `#${issue.number} ${issue.number} ${issue.title} ${issue.body_preview || ''} ${issue.labels.join(' ')}`
                .toLowerCase()
                .includes(search)
            );
            if (!repoMatches && matchingIssues.length === 0) return null;
            return {
              ...entry,
              open_issues: matchingIssues.length > 0 ? matchingIssues : entry.open_issues,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null)
        : challengeItems;

      result = {
        items: filtered,
        total_issues: filtered.reduce((sum, entry) => sum + entry.open_issues.length, 0),
      };
      break;
    }
    case 'get_project_details': {
      const found = projects.find((p) =>
        p.id === args.p_project &&
        (p.status === 'approved' || p.owner_id === user?.id || role === 'admin' ||
          data.mentors.some((m) => m.user_id === user?.id && m.domain_id === p.domain_id))
      );
      const p = found ?? (args.p_project === 'medbrief' ? fallbackPreviewChallengeProject() : undefined);
      const activity = paged(
        eligible.filter((c) => c.project_id === p?.id).sort((a, b) =>
          b.merged_at.localeCompare(a.merged_at)
        ),
      );
      const commits = p
        ? [
          {
            sha: `${p.id.slice(0, 7)}1234567890abcdef1234567890abcdef`,
            short_sha: `${p.id.slice(0, 4)}a1b`,
            message: `feat(${p.repo_name}): set up core project structure and README`,
            author_login: p.owner_username || p.repo_owner,
            author_name: p.owner_display_name || p.owner_username || p.repo_owner,
            committed_at: p.approved_at || p.created_at,
            html_url: `${p.repo_url}/commits`,
          },
          ...activity.items.slice(0, 5).map((item) => ({
            sha: `${item.id.replace(/[^a-f0-9]/gi, '').padEnd(12, '0')}abcdef`,
            short_sha: item.id.replace(/[^a-z0-9]/gi, '').slice(0, 7) || 'c0mm1t1',
            message: `${item.title} (#${item.pr_number})`,
            author_login: item.author_login,
            author_name: item.author_login,
            committed_at: item.merged_at,
            html_url: item.html_url || `${p.repo_url}/commits`,
          })),
        ]
        : [];
      const open_issues = p && p.source_type === 'mentor_personal'
        ? previewChallengeIssuesFor(p)
        : undefined;
      result = {
        project: p ?? null,
        contributions: activity.items,
        commits,
        ...(open_issues ? { open_issues } : {}),
        total: activity.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'get_leaderboard': {
      const isMentorProfile = (profileId: string) =>
        data.mentors.some((m) => m.user_id === profileId) ||
        data.roles.some((r) => r.user_id === profileId && r.role === 'mentor');
      if (args.p_domain === 'cp-dsa') {
        const cpProblems = data.cp_problems || [];
        const cpSubmissions = data.cp_submissions || [];
        const publishedIds = new Set(cpProblems.filter((p) => p.is_published).map((p) => p.id));
        const grouped = new Map<
          string,
          {
            profile: Profile;
            solved_count: number;
            correctness_score: number;
            time_score: number;
            space_score: number;
            structure_score: number;
            total_score: number;
          }
        >();
        for (const sub of cpSubmissions) {
          if (sub.status !== 'evaluated' || !publishedIds.has(sub.problem_id)) continue;
          const profile = data.profiles.find((p) => p.id === sub.user_id);
          if (!profile || isMentorProfile(profile.id)) continue;
          const entry = grouped.get(profile.id) ?? {
            profile,
            solved_count: 0,
            correctness_score: 0,
            time_score: 0,
            space_score: 0,
            structure_score: 0,
            total_score: 0,
          };
          entry.solved_count += 1;
          entry.correctness_score += sub.correctness_score ?? 0;
          entry.time_score += sub.time_complexity_score ?? 0;
          entry.space_score += sub.space_complexity_score ?? 0;
          entry.structure_score += sub.structure_score ?? 0;
          entry.total_score += sub.total_score ?? 0;
          grouped.set(profile.id, entry);
        }
        const sorted = [...grouped.values()].sort(
          (a, b) =>
            b.total_score - a.total_score ||
            b.total_score / Math.max(1, b.solved_count) -
              a.total_score / Math.max(1, a.solved_count) ||
            b.solved_count - a.solved_count ||
            a.profile.username.toLowerCase().localeCompare(b.profile.username.toLowerCase()) ||
            a.profile.github_id - b.profile.github_id,
        );
        const rankKey = (r: (typeof sorted)[number]) =>
          `${r.total_score}:${Math.round((r.total_score / Math.max(1, r.solved_count)) * 10) / 10}:${r.solved_count}`;
        const entries = sorted.map((row) => {
          const p = row.profile;
          const global = summaryFor(p.github_id, p.username);
          const avg = row.solved_count > 0
            ? Math.round((row.total_score / row.solved_count) * 10) / 10
            : null;
          return {
            profile_id: p.id,
            github_id: p.github_id,
            username: p.username,
            display_name: p.display_name,
            avatar_url: p.avatar_url,
            merged_prs: row.solved_count,
            projects_count: row.solved_count,
            quality_score: row.total_score,
            scored_prs: row.solved_count,
            avg_quality: avg,
            correctness_score: row.correctness_score,
            time_score: row.time_score,
            space_score: row.space_score,
            structure_score: row.structure_score,
            rank: sorted.findIndex((other) => rankKey(other) === rankKey(row)) + 1,
            global_merged_prs: global.merged_prs,
            global_projects_count: global.projects_count,
            global_quality_score: global.quality_score ?? 0,
            global_scored_prs: global.scored_prs ?? 0,
            global_avg_quality: global.avg_quality ?? null,
          };
        });
        result = {
          ...paged(
            entries.filter((e) =>
              e.username.toLowerCase().includes(String(args.p_search || '').toLowerCase())
            ),
          ),
          stats: {
            merged_prs: sorted.reduce((sum, r) => sum + r.solved_count, 0),
            quality_score: sorted.reduce((sum, r) => sum + r.total_score, 0),
            scored_prs: sorted.reduce((sum, r) => sum + r.solved_count, 0),
            contributors: sorted.length,
            projects: publishedIds.size,
          },
          sync: emptySync,
        };
        break;
      }
      const ranked = summarize(
        eligible.filter((c) => !args.p_domain || c.domain_id === args.p_domain),
      ).filter((row) => {
        const profile = data.profiles.find((p) => p.github_id === row.github_id);
        return Boolean(profile && !isMentorProfile(profile.id));
      });
      const entries = ranked.map((row, index) => {
        const p = data.profiles.find((p) => p.github_id === row.github_id)!;
        const global = summaryFor(p.github_id, p.username);
        return {
          ...row,
          username: p.username,
          rank: rankAt(ranked, index),
          profile_id: p.id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          global_merged_prs: global.merged_prs,
          global_projects_count: global.projects_count,
          global_quality_score: global.quality_score ?? 0,
          global_scored_prs: global.scored_prs ?? 0,
          global_avg_quality: global.avg_quality ?? null,
        };
      });
      result = {
        ...paged(
          entries.filter((e) =>
            e.username.toLowerCase().includes(String(args.p_search || '').toLowerCase())
          ),
        ),
        stats: {
          merged_prs: ranked.reduce((sum, row) => sum + row.merged_prs, 0),
          quality_score: ranked.reduce((sum, row) => sum + (row.quality_score ?? 0), 0),
          scored_prs: ranked.reduce((sum, row) => sum + (row.scored_prs ?? 0), 0),
          contributors: ranked.length,
          projects: approved.filter((p) => !args.p_domain || p.domain_id === args.p_domain).length,
        },
        sync: emptySync,
      };
      break;
    }
    case 'get_contributor': {
      let p = data.profiles.find((p) =>
        p.username.toLowerCase() === String(args.p_username).toLowerCase()
      );
      if (!p && user && user.username.toLowerCase() === String(args.p_username).toLowerCase()) {
        p = user;
      }
      const registered = Boolean(p);
      if (!p) {
        const c = eligible.find((c) =>
          c.author_login.toLowerCase() === String(args.p_username).toLowerCase()
        );
        if (c) {
          p = {
            id: `github:${c.github_user_id}`,
            github_id: c.github_user_id,
            username: c.author_login,
            display_name: c.author_login,
            avatar_url: c.author_avatar,
            bio: '',
          };
        }
      }
      const buildDaily = (rows: typeof eligible) => {
        const counts = new Map<string, number>();
        const cutoff = new Date();
        cutoff.setUTCHours(0, 0, 0, 0);
        cutoff.setUTCDate(cutoff.getUTCDate() - 29);
        const cutoffIso = cutoff.toISOString().slice(0, 10);
        for (const r of rows) {
          const day = String(r.merged_at || '').slice(0, 10);
          if (day >= cutoffIso) counts.set(day, (counts.get(day) || 0) + 1);
        }
        return Array.from(counts.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([date, count]) => ({ date, count }));
      };
      const mineActivity = eligible.filter((c) => c.github_user_id === p?.github_id);
      const activity = paged(
        [...mineActivity].sort((a, b) => b.merged_at.localeCompare(a.merged_at)),
      );
      result = {
        profile: p ?? null,
        registered,
        summary: summaryFor(p?.github_id ?? 0, p?.username || ''),
        contributions: activity.items,
        daily_contributions: buildDaily(mineActivity),
        resource_progress: registered && p
          ? (data.resource_progress || [])
            .filter((rp) => rp.user_id === p!.id)
            .map((rp) => ({
              ...rp,
              transcript_url: rp.transcript_url.startsWith('https://learn.microsoft.com/')
                ? rp.transcript_url
                : '',
              has_proof: Boolean(rp.transcript_url),
              review_note: '',
            }))
          : [],
        total: activity.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'get_my_dashboard': {
      if (!user) throw new Error('Sign in to see your dashboard.');
      const buildDaily = (rows: typeof eligible) => {
        const counts = new Map<string, number>();
        const cutoff = new Date();
        cutoff.setUTCHours(0, 0, 0, 0);
        cutoff.setUTCDate(cutoff.getUTCDate() - 29);
        const cutoffIso = cutoff.toISOString().slice(0, 10);
        for (const r of rows) {
          const day = String(r.merged_at || '').slice(0, 10);
          if (day >= cutoffIso) counts.set(day, (counts.get(day) || 0) + 1);
        }
        return Array.from(counts.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([date, count]) => ({ date, count }));
      };
      const mine = projects.filter((p) => p.owner_id === user.id || p.github_owner_id === user.github_id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const userContributions = eligible.filter((c) => c.github_user_id === user.github_id);
      const activity = paged(
        [...userContributions].sort((a, b) => b.merged_at.localeCompare(a.merged_at)),
      );
      const userAssignments = data.mentors.filter((m) => m.user_id === user.id);
      const mentorDomainSet = new Set(userAssignments.map((m) => m.domain_id));
      const mentored_projects = projects.filter((p) =>
        p.status === 'approved' &&
        (mentorDomainSet.has(p.domain_id) || p.mentor_id === user.id ||
          (p.owner_id === user.id && p.source_type === 'mentor_personal'))
      );
      const mentor_assignments = userAssignments.map((m) => ({
        ...m,
        github_team_slug: m.github_team_slug || teamSlugForDomain(m.domain_id),
        github_access_state: m.github_access_state || 'active',
        github_access_repos: slots.filter((s) => s.domain_id === m.domain_id).length,
        domain_name: domains.find((d) => d.id === m.domain_id)?.name || m.domain_id,
        slots: slots
          .filter((s) => s.domain_id === m.domain_id)
          .map((s) => ({
            id: s.id,
            status: s.status,
            repo_owner: s.repo_owner,
            repo_name: s.repo_name,
            repo_url: s.repo_url,
            slot_number: s.slot_number,
            booked_project_id: s.booked_project_id,
            booked_by_login: s.booked_by_login,
            booked_project_title: projects.find((p) => p.id === s.booked_project_id)?.title || '',
          })),
      }));
      const slotConflictMap = analyzeDomainSlotPrConflicts({
        domainSlots: slots,
        openPrsBySlotId: new Map(
          slots
            .filter((s) => s.status === 'open')
            .map((s) => [s.id, s.open_prs || []]),
        ),
      });
      const mentor_open_prs = slots
        .filter((s) => mentorDomainSet.has(s.domain_id))
        .flatMap((s) =>
          (s.open_prs || []).map((pr) => ({
            repo_kind: s.status === 'booked' ? ('booked_slot' as const) : ('open_slot' as const),
            slot_id: s.id,
            slot_number: s.slot_number,
            project_id: s.booked_project_id || undefined,
            project_title: projects.find((p) => p.id === s.booked_project_id)?.title || s.repo_name,
            domain_id: s.domain_id,
            repo_owner: s.repo_owner,
            repo_name: s.repo_name,
            repo_url: s.repo_url,
            pr_number: pr.number,
            title: pr.title,
            html_url: pr.html_url,
            created_at: pr.created_at,
            updated_at: pr.updated_at,
            user_id: pr.user_id ?? null,
            user_login: pr.user_login,
            user_avatar: pr.user_avatar,
            is_slot_allocation: pr.is_slot_allocation,
            duplicate_slot_conflict: s.status === 'open'
              ? (slotConflictMap.get(`${s.id}:${pr.number}`) || null)
              : null,
          }))
        );
      const mentor_open_issues = mentored_projects
        .filter((p) => p.source_type === 'mentor_personal')
        .map((p) => ({
          repo_kind: 'mentor_personal' as const,
          project_id: p.id,
          project_title: p.title,
          domain_id: p.domain_id,
          repo_owner: p.repo_owner,
          repo_name: p.repo_name,
          repo_url: p.repo_url,
          issue_number: 1,
          title: 'Add starter documentation & tests',
          html_url: `${p.repo_url}/issues/1`,
          created_at: p.created_at,
          updated_at: p.created_at,
          user_login: p.repo_owner,
          labels: ['good first issue'],
        }));
      const mentorRepoIds = new Set(mentored_projects.map((p) => p.id));
      const mentor_merged_prs = eligible
        .filter((c) =>
          c.github_user_id !== user.github_id &&
          (role === 'admin' || mentorRepoIds.has(c.project_id))
        )
        .map((c) => {
          const p = projects.find((proj) => proj.id === c.project_id)!;
          return {
            id: c.id,
            project_id: c.project_id,
            project_title: p.title,
            domain_id: p.domain_id,
            repo_owner: p.repo_owner,
            repo_name: p.repo_name,
            repo_url: p.repo_url,
            source_type: p.source_type,
            pr_number: c.pr_number,
            github_user_id: c.github_user_id,
            author_login: c.author_login,
            author_avatar: c.author_avatar,
            title: c.title,
            html_url: c.html_url,
            merged_at: c.merged_at,
            quality_score: c.quality_score ?? null,
            quality_feedback: c.quality_feedback || '',
            quality_scored_at: c.quality_scored_at ?? null,
          };
        })
        .sort((a, b) =>
          Number(a.quality_score === null) === Number(b.quality_score === null)
            ? b.merged_at.localeCompare(a.merged_at)
            : a.quality_score === null
            ? -1
            : 1
        );
      result = {
        projects: mine,
        mentored_projects,
        mentor_merged_prs,
        reviews: data.reviews.filter((r) => mine.some((p) => p.id === r.project_id)),
        contributions: activity.items,
        daily_contributions: buildDaily(userContributions),
        mentor_daily_contributions: buildDaily(
          eligible.filter((c) => mentorRepoIds.has(c.project_id)),
        ),
        camp_daily_contributions: role === 'admin' ? buildDaily(eligible) : [],
        mentor_assignments,
        mentor_open_prs,
        mentor_open_issues,
        mentor_token_required_repos: [],
        resource_progress: (data.resource_progress || []).filter((rp) => rp.user_id === user.id),
        open_slot_prs: [],
        open_contributions: [],
        summary: summaryFor(user.github_id, user.username),
        total: activity.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'list_review_proposals': {
      if (!user || role === 'participant') throw new Error('Assigned mentor access required.');
      const assigned = domains.filter((d) =>
        role === 'admin' || data.mentors.some((m) => m.user_id === user.id && m.domain_id === d.id)
      );
      const list = paged(
        projects.filter((p) =>
          p.status === 'pending' && assigned.some((d) => d.id === p.domain_id) &&
          (!args.p_domain || p.domain_id === args.p_domain)
        ),
      );
      const assignedSlots = slots.filter((s) =>
        assigned.some((d) => d.id === s.domain_id) &&
        (!args.p_domain || s.domain_id === args.p_domain)
      );
      const reviewConflictMap = analyzeDomainSlotPrConflicts({
        domainSlots: assignedSlots,
        openPrsBySlotId: new Map(
          assignedSlots
            .filter((s) => s.status === 'open')
            .map((s) => [s.id, s.open_prs || []]),
        ),
      });
      result = {
        projects: list.items,
        domains: assigned,
        slots: assignedSlots.map((s) => ({
          ...s,
          open_prs: (s.open_prs || []).map((pr) => ({
            ...pr,
            duplicate_slot_conflict: s.status === 'open'
              ? (reviewConflictMap.get(`${s.id}:${pr.number}`) || null)
              : null,
          })),
        })),
        total: list.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'get_admin_overview': {
      if (!user || role !== 'admin') throw new Error('Administrator access required.');
      const profiles = data.profiles.filter((p) =>
        p.username.toLowerCase().includes(String(args.p_profile_query || '').toLowerCase())
      );
      const rawSubmissions = (data.resource_progress || [])
        .map((rp) => {
          const profile = data.profiles.find((p) => p.id === rp.user_id);
          return profile
            ? {
              ...rp,
              has_proof: Boolean(rp.transcript_url),
              username: profile.username,
              display_name: profile.display_name || profile.username,
              avatar_url: profile.avatar_url || '',
            }
            : null;
        })
        .filter((item): item is NonNullable<typeof item> =>
          Boolean(
            item &&
              item.username.toLowerCase().includes(String(args.p_profile_query || '').toLowerCase()),
          )
        );
      const driveUsersByFileId = new Map<string, string[]>();
      const parsedSubmissions = rawSubmissions.map((item) => {
        const parsed = parseResourceProofUrl(item.transcript_url);
        if (parsed.ok && parsed.kind === 'drive' && parsed.driveFileId) {
          const list = driveUsersByFileId.get(parsed.driveFileId) || [];
          if (!list.includes(item.username)) list.push(item.username);
          driveUsersByFileId.set(parsed.driveFileId, list);
        }
        return { item, parsed };
      });
      const resource_submissions: AdminResourceSubmission[] = parsedSubmissions.map(({ item, parsed }) => {
        if (!parsed.ok || parsed.kind === 'none') {
          return {
            ...item,
            proof_kind: 'none',
            drive_file_id: '',
            drive_preview_url: '',
            learn_share_id: '',
            duplicate_with: [],
            transcript_summary: null,
          };
        }
        if (parsed.kind === 'drive') {
          return {
            ...item,
            proof_kind: 'drive',
            drive_file_id: parsed.driveFileId,
            drive_preview_url: parsed.previewImageUrl,
            learn_share_id: '',
            duplicate_with: (driveUsersByFileId.get(parsed.driveFileId) || []).filter(
              (u) => u !== item.username,
            ),
            transcript_summary: null,
          };
        }
        return {
          ...item,
          proof_kind: 'transcript',
          drive_file_id: '',
          drive_preview_url: '',
          learn_share_id: parsed.learnShareId,
          duplicate_with: [],
          transcript_summary: null,
        };
      });
      const announcements = [...(data.announcements || [])].sort((a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        b.created_at.localeCompare(a.created_at) ||
        a.id.localeCompare(b.id)
      );
      result = {
        projects: projects.filter((p) => p.status === 'approved'),
        profiles: profiles.slice(0, 25),
        mentor_profiles: data.profiles.filter((p) => data.mentors.some((m) => m.user_id === p.id)),
        domains,
        mentors: data.mentors,
        slots,
        announcements,
        resource_submissions,
        settings: data.settings,
        sync_runs: [],
        audit_logs: [],
        total_profiles: profiles.length,
        total_audit_logs: 0,
        page,
        page_size: size,
        sync: emptySync,
      };
      break;
    }
    case 'get_cp_arena': {
      const weekArg = args.p_week != null && args.p_week !== '' ? Number(args.p_week) : null;
      const isMentorProfile = (profileId: string) =>
        data.mentors.some((m) => m.user_id === profileId) ||
        data.roles.some((r) => r.user_id === profileId && r.role === 'mentor');
      const isCpMentorOrAdmin = Boolean(
        user && (
          role === 'admin' ||
          data.mentors.some((m) => m.user_id === user.id && m.domain_id === 'cp-dsa')
        ),
      );
      const cpProblems = data.cp_problems || [];
      const cpEditorialResources = data.cp_editorial_resources || [];
      const cpSubmissions = data.cp_submissions || [];
      const nowMs = Date.now();
      const isEditorialUnlocked = (p: (typeof cpProblems)[number]) => {
        if (!p.editorial_published) return false;
        if (!p.editorial_unlock_at) return true;
        const ts = Date.parse(p.editorial_unlock_at);
        return Number.isFinite(ts) && nowMs >= ts;
      };
      const isResourceUnlocked = (r: (typeof cpEditorialResources)[number]) => {
        if (!r.is_published) return false;
        if (!r.unlock_at) return true;
        const ts = Date.parse(r.unlock_at);
        return Number.isFinite(ts) && nowMs >= ts;
      };
      const editorial_resources = cpEditorialResources
        .filter((r) => (r.is_published || isCpMentorOrAdmin) && (weekArg === null || r.week_number === weekArg))
        .map((r) => {
          const unlocked = isResourceUnlocked(r);
          return {
            ...r,
            is_unlocked: unlocked,
            resource_url: isCpMentorOrAdmin || unlocked ? r.resource_url : '',
            author_username: data.profiles.find((u) => u.id === r.created_by)?.username || '',
          };
        })
        .sort((a, b) =>
          a.week_number - b.week_number ||
          b.created_at.localeCompare(a.created_at) ||
          a.id.localeCompare(b.id)
        );
      const problems = cpProblems
        .filter((p) => (p.is_published || isCpMentorOrAdmin) && (weekArg === null || p.week_number === weekArg))
        .map((p) => {
          const allTests = p.test_cases || [];
          const sampleTests = allTests.filter((t) => !t.is_hidden);
          const hiddenCount = allTests.filter((t) => t.is_hidden).length;
          const unlocked = isEditorialUnlocked(p);
          const { test_cases: _hiddenCases, ...safeProb } = p;
          return {
            ...safeProb,
            topic_tags: p.topic_tags || [],
            editorial_is_unlocked: unlocked,
            editorial_md: isCpMentorOrAdmin || unlocked ? (p.editorial_md || '') : '',
            sample_tests: sampleTests,
            sample_test_count: sampleTests.length,
            hidden_test_count: hiddenCount,
            author_username: data.profiles.find((u) => u.id === p.created_by)?.username || '',
            submission_count: cpSubmissions.filter((s) => s.problem_id === p.id).length,
            evaluated_count: cpSubmissions.filter((s) => s.problem_id === p.id && s.status === 'evaluated').length,
          };
        })
        .sort((a, b) =>
          a.week_number - b.week_number ||
          a.problem_code.localeCompare(b.problem_code) ||
          a.created_at.localeCompare(b.created_at)
        );
      const my_submissions = user
        ? cpSubmissions
          .filter((s) => s.user_id === user.id)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id))
        : [];
      const publishedInScope = new Set(
        cpProblems
          .filter((p) => p.is_published && (weekArg === null || p.week_number === weekArg))
          .map((p) => p.id),
      );
      const standingMap = new Map<
        string,
        {
          profile: Profile;
          solved_count: number;
          correctness_score: number;
          time_score: number;
          space_score: number;
          structure_score: number;
          total_score: number;
          problem_scores: Record<string, number>;
        }
      >();
      for (const sub of cpSubmissions) {
        if (sub.status !== 'evaluated' || !publishedInScope.has(sub.problem_id)) continue;
        const profile = data.profiles.find((p) => p.id === sub.user_id);
        if (!profile || isMentorProfile(profile.id)) continue;
        const row = standingMap.get(profile.id) ?? {
          profile,
          solved_count: 0,
          correctness_score: 0,
          time_score: 0,
          space_score: 0,
          structure_score: 0,
          total_score: 0,
          problem_scores: {},
        };
        row.solved_count += 1;
        row.correctness_score += sub.correctness_score ?? 0;
        row.time_score += sub.time_complexity_score ?? 0;
        row.space_score += sub.space_complexity_score ?? 0;
        row.structure_score += sub.structure_score ?? 0;
        row.total_score += sub.total_score ?? 0;
        row.problem_scores[sub.problem_id] = sub.total_score ?? 0;
        standingMap.set(profile.id, row);
      }
      const sortedStandings = [...standingMap.values()].sort(
        (a, b) =>
          b.total_score - a.total_score ||
          b.total_score / Math.max(1, b.solved_count) -
            a.total_score / Math.max(1, a.solved_count) ||
          b.solved_count - a.solved_count ||
          a.profile.username.toLowerCase().localeCompare(b.profile.username.toLowerCase()) ||
          a.profile.github_id - b.profile.github_id,
      );
      const standingKey = (r: (typeof sortedStandings)[number]) =>
        `${r.total_score}:${Math.round((r.total_score / Math.max(1, r.solved_count)) * 10) / 10}:${r.solved_count}`;
      const standings = sortedStandings.map((row) => ({
        profile_id: row.profile.id,
        github_id: row.profile.github_id,
        username: row.profile.username,
        display_name: row.profile.display_name || row.profile.username,
        avatar_url: row.profile.avatar_url,
        solved_count: row.solved_count,
        correctness_score: row.correctness_score,
        time_score: row.time_score,
        space_score: row.space_score,
        structure_score: row.structure_score,
        total_score: row.total_score,
        avg_score: row.solved_count > 0
          ? Math.round((row.total_score / row.solved_count) * 10) / 10
          : null,
        problem_scores: row.problem_scores,
        rank: sortedStandings.findIndex((o) => standingKey(o) === standingKey(row)) + 1,
      }));
      result = {
        problems,
        editorial_resources,
        my_submissions,
        standings,
        is_cp_mentor: isCpMentorOrAdmin,
        judge_enabled: true,
        judge_provider: 'onlinecompiler',
      };
      break;
    }
    case 'get_cp_mentor_queue': {
      const isMentorProfile = (profileId: string) =>
        data.mentors.some((m) => m.user_id === profileId) ||
        data.roles.some((r) => r.user_id === profileId && r.role === 'mentor');
      const isCpMentorOrAdmin = Boolean(
        user && (
          role === 'admin' ||
          data.mentors.some((m) => m.user_id === user.id && m.domain_id === 'cp-dsa')
        ),
      );
      if (!isCpMentorOrAdmin) {
        throw new Error('CP & DSA mentor or administrator access required.');
      }
      const cpProblems = data.cp_problems || [];
      const cpEditorialResources = data.cp_editorial_resources || [];
      const cpSubmissions = data.cp_submissions || [];
      const nowMs = Date.now();
      const editorial_resources = cpEditorialResources
        .map((r) => {
          const unlockTs = r.unlock_at ? Date.parse(r.unlock_at) : NaN;
          const unlocked = Boolean(
            r.is_published && (!r.unlock_at || (Number.isFinite(unlockTs) && nowMs >= unlockTs)),
          );
          return {
            ...r,
            is_unlocked: unlocked,
            author_username: data.profiles.find((u) => u.id === r.created_by)?.username || '',
          };
        })
        .sort((a, b) =>
          a.week_number - b.week_number ||
          b.created_at.localeCompare(a.created_at) ||
          a.id.localeCompare(b.id)
        );
      const problems = cpProblems
        .map((p) => {
          const allTests = p.test_cases || [];
          const sampleCount = allTests.filter((t) => !t.is_hidden).length;
          const hiddenCount = allTests.filter((t) => t.is_hidden).length;
          const unlockTs = p.editorial_unlock_at ? Date.parse(p.editorial_unlock_at) : NaN;
          const unlocked = Boolean(
            p.editorial_published && (!p.editorial_unlock_at || (Number.isFinite(unlockTs) && nowMs >= unlockTs)),
          );
          return {
            ...p,
            topic_tags: p.topic_tags || [],
            editorial_is_unlocked: unlocked,
            sample_test_count: sampleCount,
            hidden_test_count: hiddenCount,
            author_username: data.profiles.find((u) => u.id === p.created_by)?.username || '',
            submission_count: cpSubmissions.filter((s) => s.problem_id === p.id).length,
            evaluated_count: cpSubmissions.filter((s) => s.problem_id === p.id && s.status === 'evaluated').length,
          };
        })
        .sort((a, b) =>
          a.week_number - b.week_number ||
          a.problem_code.localeCompare(b.problem_code) ||
          a.created_at.localeCompare(b.created_at)
        );
      const statusOrder = (status: string) =>
        status === 'submitted' ? 0 : status === 'needs_revision' ? 1 : 2;
      const submissions = cpSubmissions
        .map((s) => {
          const prob = cpProblems.find((p) => p.id === s.problem_id);
          const author = data.profiles.find((u) => u.id === s.user_id);
          if (!prob || !author) return null;
          return {
            ...s,
            username: author.username,
            display_name: author.display_name || author.username,
            avatar_url: author.avatar_url,
            week_number: prob.week_number,
            problem_code: prob.problem_code,
            problem_title: prob.title,
            evaluated_by_username: data.profiles.find((eu) => eu.id === s.evaluated_by)?.username || '',
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) =>
          statusOrder(a.status) - statusOrder(b.status) ||
          b.updated_at.localeCompare(a.updated_at) ||
          a.id.localeCompare(b.id)
        );
      const publishedIds = new Set(cpProblems.filter((p) => p.is_published).map((p) => p.id));
      const standingMap = new Map<
        string,
        {
          profile: Profile;
          solved_count: number;
          correctness_score: number;
          time_score: number;
          space_score: number;
          structure_score: number;
          total_score: number;
          problem_scores: Record<string, number>;
        }
      >();
      for (const sub of cpSubmissions) {
        if (sub.status !== 'evaluated' || !publishedIds.has(sub.problem_id)) continue;
        const profile = data.profiles.find((p) => p.id === sub.user_id);
        if (!profile || isMentorProfile(profile.id)) continue;
        const row = standingMap.get(profile.id) ?? {
          profile,
          solved_count: 0,
          correctness_score: 0,
          time_score: 0,
          space_score: 0,
          structure_score: 0,
          total_score: 0,
          problem_scores: {},
        };
        row.solved_count += 1;
        row.correctness_score += sub.correctness_score ?? 0;
        row.time_score += sub.time_complexity_score ?? 0;
        row.space_score += sub.space_complexity_score ?? 0;
        row.structure_score += sub.structure_score ?? 0;
        row.total_score += sub.total_score ?? 0;
        row.problem_scores[sub.problem_id] = sub.total_score ?? 0;
        standingMap.set(profile.id, row);
      }
      const sortedStandings = [...standingMap.values()].sort(
        (a, b) =>
          b.total_score - a.total_score ||
          b.total_score / Math.max(1, b.solved_count) -
            a.total_score / Math.max(1, a.solved_count) ||
          b.solved_count - a.solved_count ||
          a.profile.username.toLowerCase().localeCompare(b.profile.username.toLowerCase()) ||
          a.profile.github_id - b.profile.github_id,
      );
      const standingKey = (r: (typeof sortedStandings)[number]) =>
        `${r.total_score}:${Math.round((r.total_score / Math.max(1, r.solved_count)) * 10) / 10}:${r.solved_count}`;
      const standings = sortedStandings.map((row) => ({
        profile_id: row.profile.id,
        github_id: row.profile.github_id,
        username: row.profile.username,
        display_name: row.profile.display_name || row.profile.username,
        avatar_url: row.profile.avatar_url,
        solved_count: row.solved_count,
        correctness_score: row.correctness_score,
        time_score: row.time_score,
        space_score: row.space_score,
        structure_score: row.structure_score,
        total_score: row.total_score,
        avg_score: row.solved_count > 0
          ? Math.round((row.total_score / row.solved_count) * 10) / 10
          : null,
        problem_scores: row.problem_scores,
        rank: sortedStandings.findIndex((o) => standingKey(o) === standingKey(row)) + 1,
      }));
      result = {
        problems,
        editorial_resources,
        submissions,
        standings,
        judge_enabled: true,
        judge_provider: 'onlinecompiler',
      };
      break;
    }
  }
  return result as ReadResults[N];
}
