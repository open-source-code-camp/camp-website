/**
 * In-memory filtering & pagination helpers matching the SQL read models
 * so cached project catalogs and leaderboards never hit Supabase for search.
 */

export function clampPage(value) {
  const num = Math.floor(Number(value) || 1);
  return Math.min(100000, Math.max(1, num));
}

export function clampPageSize(value) {
  const num = Math.floor(Number(value) || 25);
  return Math.min(50, Math.max(1, num));
}

export function filterProjectCatalog(catalog, args = {}) {
  const domain = typeof args.p_domain === 'string' && args.p_domain ? args.p_domain : null;
  const technology = typeof args.p_technology === 'string' && args.p_technology
    ? args.p_technology
    : null;
  const search = typeof args.p_search === 'string'
    ? args.p_search.slice(0, 200).toLowerCase()
    : '';
  const page = clampPage(args.p_page);
  const pageSize = clampPageSize(args.p_page_size);

  const allItems = Array.isArray(catalog?.items) ? catalog.items : [];
  const filtered = allItems.filter((project) => {
    if (domain && project.domain_id !== domain) return false;
    const stack = Array.isArray(project.tech_stack) ? project.tech_stack : [];
    if (technology && !stack.includes(technology)) return false;
    if (search) {
      const haystack = [
        project.title,
        project.description,
        stack.join(' '),
        project.help_needed,
      ]
        .filter((part) => typeof part === 'string' && part.length > 0)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(search)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const dateOrder = String(b.created_at || '').localeCompare(String(a.created_at || ''));
    if (dateOrder !== 0) return dateOrder;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  const start = (page - 1) * pageSize;
  const technologies = Array.isArray(catalog?.technologies)
    ? catalog.technologies
    : [...new Set(allItems.flatMap((p) => (Array.isArray(p.tech_stack) ? p.tech_stack : [])))].sort();

  return {
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    page_size: pageSize,
    all_projects: typeof catalog?.all_projects === 'number' ? catalog.all_projects : allItems.length,
    technologies,
  };
}

export function filterLeaderboardCatalog(leaderboard, args = {}) {
  const search = typeof args.p_search === 'string'
    ? args.p_search.slice(0, 100).toLowerCase()
    : '';
  const page = clampPage(args.p_page);
  const pageSize = clampPageSize(args.p_page_size);

  const allItems = Array.isArray(leaderboard?.items) ? leaderboard.items : [];
  const filtered = search
    ? allItems.filter((row) => String(row.username || '').toLowerCase().includes(search))
    : allItems;

  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    page_size: pageSize,
    stats: leaderboard?.stats ?? { merged_prs: 0, quality_score: 0, scored_prs: 0, contributors: 0, projects: 0 },
    sync: leaderboard?.sync,
  };
}

