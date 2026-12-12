import type { Activity, CampData, Profile, ReadResults, Role, SyncHealth } from '../types';
import { slotsUsed, summarize } from './rules';

export const emptySync: SyncHealth = {
  last_complete_sync_at: null,
  last_run_at: null,
  pending_projects: 0,
  failed_projects: 0,
  metadata_pending_projects: 0,
  metadata_failed_projects: 0,
};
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
      { github_id: id, username, merged_prs: 0, projects_count: 0 };
  let result: unknown;
  switch (name) {
    case 'get_home_summary':
      result = {
        domains,
        settings: data.settings,
        mentors: data.profiles.filter((p) => data.mentors.some((m) => m.user_id === p.id)),
        domain_mentors,
        slots,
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
    case 'get_project_details': {
      const p = projects.find((p) =>
        p.id === args.p_project &&
        (p.status === 'approved' || p.owner_id === user?.id || role === 'admin' ||
          data.mentors.some((m) => m.user_id === user?.id && m.domain_id === p.domain_id))
      );
      const activity = paged(
        eligible.filter((c) => c.project_id === p?.id).sort((a, b) =>
          b.merged_at.localeCompare(a.merged_at)
        ),
      );
      result = {
        project: p ?? null,
        contributions: activity.items,
        total: activity.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'get_leaderboard': {
      const ranked = summarize(
        eligible.filter((c) => !args.p_domain || c.domain_id === args.p_domain),
      ).filter((row) => data.profiles.some((p) => p.github_id === row.github_id));
      const entries = ranked.map((row) => {
        const p = data.profiles.find((p) => p.github_id === row.github_id)!;
        const global = summaryFor(p.github_id, p.username);
        return {
          ...row,
          username: p.username,
          rank: ranked.findIndex((r) => r.merged_prs === row.merged_prs) + 1,
          profile_id: p.id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          global_merged_prs: global.merged_prs,
          global_projects_count: global.projects_count,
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
      const activity = paged(
        eligible.filter((c) => c.github_user_id === p?.github_id).sort((a, b) =>
          b.merged_at.localeCompare(a.merged_at)
        ),
      );
      result = {
        profile: p ?? null,
        registered,
        summary: summaryFor(p?.github_id ?? 0, p?.username || ''),
        contributions: activity.items,
        total: activity.total,
        page,
        page_size: size,
      };
      break;
    }
    case 'get_my_dashboard': {
      if (!user) throw new Error('Sign in to see your dashboard.');
      const mine = projects.filter((p) => p.owner_id === user.id).sort((a, b) =>
        b.created_at.localeCompare(a.created_at)
      );
      const activity = paged(
        eligible.filter((c) => c.github_user_id === user.github_id).sort((a, b) =>
          b.merged_at.localeCompare(a.merged_at)
        ),
      );
      const mentor_assignments = data.mentors
        .filter((m) => m.user_id === user.id)
        .map((m) => ({
          ...m,
          github_team_slug: m.github_team_slug || `${m.domain_id}-mentors`,
          github_access_state: m.github_access_state || 'active',
          github_access_repos: slots.filter((s) => s.domain_id === m.domain_id).length,
          domain_name: domains.find((d) => d.id === m.domain_id)?.name || m.domain_id,
          slots: slots
            .filter((s) => s.domain_id === m.domain_id)
            .map((s) => ({
              repo_owner: s.repo_owner,
              repo_name: s.repo_name,
              repo_url: s.repo_url,
              slot_number: s.slot_number,
            })),
        }));
      result = {
        projects: mine,
        reviews: data.reviews.filter((r) => mine.some((p) => p.id === r.project_id)),
        contributions: activity.items,
        mentor_assignments,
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
      result = {
        projects: list.items,
        domains: assigned,
        slots: slots.filter((s) =>
          assigned.some((d) => d.id === s.domain_id) &&
          (!args.p_domain || s.domain_id === args.p_domain)
        ),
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
      result = {
        projects: projects.filter((p) => p.status === 'approved'),
        profiles: profiles.slice(0, 25),
        mentor_profiles: data.profiles.filter((p) => data.mentors.some((m) => m.user_id === p.id)),
        domains,
        mentors: data.mentors,
        slots,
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
  }
  return result as ReadResults[N];
}
