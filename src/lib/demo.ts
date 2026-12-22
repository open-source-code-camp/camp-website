import type { CampData, Contribution, CpProblem, CpSubmission, Domain, DomainSlot, Project } from '../types';

export const domains: Domain[] = [
  {
    id: 'web-dev',
    name: 'Web & Game Development',
    biome: 'Builder’s Village',
    description:
      'Frontend and full-stack development, web applications, interactive browser experiences, browser-based games, and modern web technologies.',
    capacity: 12,
  },
  {
    id: 'cp-dsa',
    name: 'CP & DSA',
    biome: 'Algorithm Bastion',
    description:
      'Algorithmic problem-solving, data structures, competitive programming challenges, algorithm optimization, and open-source DSA implementations.',
    capacity: 12,
  },
  {
    id: 'ai-ml',
    name: 'AI & Machine Learning',
    biome: 'Circuit Caverns',
    description:
      'Applied machine learning, generative AI, AI-powered applications, ML pipelines, and intelligent tools.',
    capacity: 12,
  },
];
const seeds = [
  [
    'pixel-garden',
    'Pixel Garden',
    'web-dev',
    'A cozy browser game where your real-world habits grow a tiny pixel garden. Help build accessible controls, new plants, and a world that feels alive.',
    ['TypeScript', 'Canvas'],
    'Game mechanics, pixel art, and accessibility',
    'camp-builder',
  ],
  [
    'open-campus',
    'Open Campus',
    'web-dev',
    'A welcoming student-built directory for campus clubs and events. Help make community discovery simpler with search, accessible interfaces, and thoughtful design.',
    ['React', 'TypeScript'],
    'Frontend, search, and accessibility',
    'river-builds',
  ],
  [
    'leaf-lens',
    'Leaf Lens',
    'ai-ml',
    'An educational plant-image classifier with an explainable prediction interface. Explore model evaluation, data quality, and ways to communicate uncertainty.',
    ['Python', 'TensorFlow'],
    'Model evaluation, datasets, and documentation',
    'moss-codes',
  ],
  [
    'algo-arena',
    'Algo Arena',
    'cp-dsa',
    'A curated competitive programming practice sheet with step-by-step explanations, complexity notes, and automated solution tests.',
    ['C++', 'Python'],
    'Editorial writeups, test cases, and edge-case coverage',
    'pine-plays',
  ],
  [
    'dsa-visualizer',
    'DSA Visualizer',
    'cp-dsa',
    'An interactive graph, tree, and dynamic programming visualizer that steps through classic algorithms cleanly for learners.',
    ['TypeScript', 'React'],
    'Graph algorithms, step traces, and UI tests',
    'sprout-dev',
  ],
  [
    'signal-notes',
    'Signal Notes',
    'ai-ml',
    'A local-first experiment in organizing learning notes by topic. Work on transparent text classification and useful, explainable suggestions.',
    ['Python', 'scikit-learn'],
    'NLP experiments and data visualization',
    'fern-dev',
  ],
] as const;
const date = '2026-12-01T10:00:00Z';
export function initialDemo(): CampData {
  const profiles = [
    'camp-builder',
    'river-builds',
    'moss-codes',
    'fern-dev',
    'camp-mentor',
    'pine-plays',
    'sprout-dev',
    'aria-mentor',
    'kiran-mentor',
  ].map((username, index) => ({
    id: index < 7 ? `demo-user-${index}` : `demo-mentor-${index - 5}`,
    github_id: 900000 + index,
    username,
    display_name: [
      'Alex Builder',
      'River',
      'Moss',
      'Fern',
      'Camp Mentor',
      'Pine',
      'Sprout',
      'Aria Mentor',
      'Kiran Mentor',
    ][index],
    avatar_url: '',
    bio: 'Exploring open source, one small contribution at a time.',
  }));
  const projects: Project[] = seeds.map((
    [id, title, domain_id, description, tech_stack, help_needed, owner],
    index,
  ) => ({
    id,
    title,
    domain_id,
    description,
    tech_stack: [...tech_stack],
    help_needed,
    owner_id: profiles.find((p) => p.username === owner)!.id,
    github_repo_id: 800000 + index,
    github_owner_id: profiles.find((p) => p.username === owner)!.github_id,
    repo_owner: owner,
    repo_name: id,
    repo_url: `https://github.com/${owner}/${id}`,
    deployment_url: '',
    thumbnail_url: '',
    source_type: 'org_slot',
    slot_number: Math.floor(index / 3) + 1,
    mentor_id: 'demo-user-4',
    status: 'approved',
    created_at: date,
    approved_at: date,
    last_synced_at: null,
    last_sync_error: null,
    stars_count: [42, 18, 27, 9, 0, 13][index],
    open_issues_count: [7, 4, 6, 3, 0, 5][index],
    has_issues: true,
    metadata_synced_at: null,
    metadata_sync_error: null,
  }));
  const slots: DomainSlot[] = domains.map((d, index) => ({
    id: `demo-slot-${d.id}-3`,
    domain_id: d.id,
    slot_number: 3,
    repo_owner: 'open-source-code-camp',
    repo_name: `${d.id}-slot-3`,
    repo_url: `https://github.com/open-source-code-camp/${d.id}-slot-3`,
    github_repo_id: 850000 + index,
    status: 'open',
    booked_project_id: null,
    booked_by_user_id: null,
    booked_by_github_id: null,
    booked_by_login: '',
    booked_pr_number: null,
    booked_at: null,
    maintainer_granted_at: null,
    open_prs: [
      {
        number: 1,
        title: `${d.name} Starter Hub`,
        html_url: `https://github.com/open-source-code-camp/${d.id}-slot-3/pull/1`,
        created_at: date,
        updated_at: date,
        user_login: 'camp-builder',
        user_avatar: '',
        is_slot_allocation: true,
        parsed: {
          title: `${d.name} Starter Hub`,
          description:
            'A beginner-friendly open source workspace with clear starter issues and testing guides.',
          tech_stack: ['TypeScript', 'Testing'],
          help_needed: 'Documentation, accessibility, and tests',
          thumbnail_url: '',
        },
      },
    ],
  }));
  const contributions: Contribution[] = Array.from({ length: 12 }, (_, index) => {
    const author = profiles[index < 6 ? 0 : index < 10 ? 1 : 2];
    const project = projects[index % 3];
    return {
      id: `demo-pr-${index}`,
      project_id: project.id,
      github_repo_id: project.github_repo_id,
      pr_number: index + 1,
      github_user_id: author.github_id,
      author_login: author.username,
      author_avatar: '',
      title: [
        'Improve keyboard navigation',
        'Add beginner contribution guide',
        'Fix responsive layout',
        'Add model evaluation examples',
      ][index % 4],
      html_url: '',
      merged_at: `2026-12-0${2 + index % 3}T12:00:00Z`,
      quality_score: index % 4 === 0 ? null : [9, 8, 9][index % 3],
      quality_feedback: index % 4 === 0
        ? ''
        : 'Clean implementation, readable code, and aligned with repository guidelines.',
      quality_scored_at: index % 4 === 0 ? null : `2026-12-0${3 + index % 3}T14:00:00Z`,
    };
  });
  return {
    domains: structuredClone(domains),
    projects,
    profiles,
    contributions,
    reviews: [],
    mentors: [
      ...domains.map((d) => ({ user_id: 'demo-user-4', domain_id: d.id })),
      { user_id: 'demo-mentor-2', domain_id: 'web-dev' },
      { user_id: 'demo-mentor-2', domain_id: 'ai-ml' },
      { user_id: 'demo-mentor-3', domain_id: 'cp-dsa' },
    ],
    roles: [
      { user_id: 'demo-user-4', role: 'mentor' },
      { user_id: 'demo-mentor-2', role: 'mentor' },
      { user_id: 'demo-mentor-3', role: 'mentor' },
      { user_id: 'demo-admin', role: 'admin' },
    ],
    slots,
    resource_progress: [
      {
        id: 'demo-res-1',
        user_id: 'demo-user-1',
        plan_id: 'basic',
        status: 'completed',
        transcript_url: 'https://learn.microsoft.com/en-us/users/river-builds/transcript',
        verified: false,
        verified_at: null,
        updated_at: date,
      },
    ],
    announcements: [
      {
        id: 'demo-ann-1',
        title: 'Phase 1 Slot Booking & Participant Handbook Live',
        body: 'Explore open domain slots under Projects, submit your single slot-allocation PR per domain by Dec 19, and read the illustrated Participant Guide before opening your first PR.',
        category: 'important',
        link_url: '',
        link_label: '',
        pinned: true,
        is_active: true,
        author_username: 'camp-admin',
        created_at: '2026-12-15T09:00:00Z',
        updated_at: '2026-12-15T09:00:00Z',
      },
      {
        id: 'demo-ann-2',
        title: 'Weekly Challenge Round 1 Opens Dec 22',
        body: 'Round 1 problem statements will drop on Dec 22. Complete the mandatory Basic Microsoft Learn Foundation Plan on Resources to qualify for your co-branded certificate.',
        category: 'round',
        link_url: 'https://unstop.com/o/2TWian8?lb=AfsHY9l&utm_medium=Share&utm_source=abviee29576&utm_campaign=Online_coding_challenge',
        link_label: 'View event on Unstop',
        pinned: false,
        is_active: true,
        author_username: 'camp-admin',
        created_at: '2026-12-15T08:00:00Z',
        updated_at: '2026-12-15T08:00:00Z',
      },
    ],
    cp_problems: [
      {
        id: 'cp-prob-1',
        week_number: 1,
        problem_code: 'W1-A',
        title: 'Balanced Segment Windows',
        difficulty: 'easy',
        statement:
          'Given an array of n integers and an integer k, find the maximum length of a contiguous subarray whose distinct element count does not exceed k. Print both the optimal length and the 0-indexed start and end bounds.',
        input_format:
          'First line: two integers n and k (1 <= k <= n <= 200000).\nSecond line: n space-separated integers a[i] (-10^9 <= a[i] <= 10^9).',
        output_format:
          'Print three integers: max_length left_index right_index.',
        constraints_text: 'Time limit: 1.0s · Target O(n) sliding window with hash/frequency map.',
        sample_input: '7 2\n1 2 1 3 2 2 1',
        sample_output: '4 3 6',
        additional_requirements:
          'Include your exact time/space recurrence, test the edge cases n = 1 and k = 1, and attach a terminal screenshot showing all sample & edge tests passing.',
        deadline_at: '2026-12-28T18:29:00Z',
        is_published: true,
        created_by: 'demo-user-4',
        created_at: date,
        updated_at: date,
      },
      {
        id: 'cp-prob-2',
        week_number: 1,
        problem_code: 'W1-B',
        title: 'Minimum Toll Relay Graph',
        difficulty: 'medium',
        statement:
          'You are given a weighted directed graph of n checkpoints and m one-way bridges. You may reverse at most one bridge direction at double its toll. Compute the minimum cost from node 1 to node n, or print -1 if unreachable.',
        input_format:
          'First line: n and m (2 <= n <= 100000, 1 <= m <= 200000).\nNext m lines: u v w (1 <= u, v <= n, 1 <= w <= 10^9).',
        output_format: 'Single integer: minimum total cost from 1 to n, or -1.',
        constraints_text: 'Time limit: 2.0s · Use Dijkstra over a 2-state layered graph.',
        sample_input: '4 3\n1 2 4\n3 2 3\n3 4 5',
        sample_output: '15',
        additional_requirements:
          'Explain why standard unweighted BFS fails here and attach a screenshot of your layered-graph dry run.',
        deadline_at: '2026-12-28T18:29:00Z',
        is_published: true,
        created_by: 'demo-user-4',
        created_at: date,
        updated_at: date,
      },
      {
        id: 'cp-prob-3',
        week_number: 2,
        problem_code: 'W2-A',
        title: 'Convex Hull Parcel Scheduler',
        difficulty: 'hard',
        statement:
          'Divide a sequence of n parcels into contiguous batches where batch cost equals (sum of weights)^2 + C. Minimize total dispatch cost across all partitions.',
        input_format:
          'First line: n and C (1 <= n <= 200000, 0 <= C <= 10^12).\nSecond line: n positive integers w[i].',
        output_format: 'Single integer: minimum total dispatch cost.',
        constraints_text: 'Time limit: 2.0s · Target O(n) or O(n log n) via Convex Hull Trick.',
        sample_input: '4 10\n2 3 1 4',
        sample_output: '78',
        additional_requirements:
          'Derive the DP transition inequality and attach a verification output screenshot.',
        deadline_at: '2027-01-04T18:29:00Z',
        is_published: true,
        created_by: 'demo-mentor-3',
        created_at: '2026-12-08T10:00:00Z',
        updated_at: '2026-12-08T10:00:00Z',
      },
    ] as CpProblem[],
    cp_submissions: [
      {
        id: 'cp-sub-1',
        problem_id: 'cp-prob-1',
        user_id: 'demo-user-5',
        language: 'cpp',
        source_code:
          '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  int n, k; cin >> n >> k;\n  vector<long long> a(n);\n  for (auto &x : a) cin >> x;\n  unordered_map<long long, int> freq;\n  int l = 0, bestLen = 0, bestL = 0, bestR = 0;\n  for (int r = 0; r < n; ++r) {\n    freq[a[r]]++;\n    while ((int)freq.size() > k) {\n      if (--freq[a[l]] == 0) freq.erase(a[l]);\n      l++;\n    }\n    if (r - l + 1 > bestLen) { bestLen = r - l + 1; bestL = l; bestR = r; }\n  }\n  cout << bestLen << " " << bestL << " " << bestR << "\\n";\n}',
        program_output: '4 3 6',
        claimed_time_complexity: 'O(n) average with sliding window',
        claimed_space_complexity: 'O(k) distinct keys in map',
        approach_notes:
          'Two-pointer sliding window maintains at most k distinct elements; right pointer advances monotonically and left pointer erases zero-frequency keys.',
        screenshot_urls: [],
        time_complexity_score: 9,
        space_complexity_score: 8,
        structure_score: 9,
        total_score: 26,
        mentor_feedback: 'Clean O(n) window logic. Reserve unordered_map capacity to avoid rehashing.',
        status: 'evaluated',
        evaluated_by: 'demo-user-4',
        evaluated_at: '2026-12-05T15:00:00Z',
        created_at: '2026-12-04T12:00:00Z',
        updated_at: '2026-12-05T15:00:00Z',
      },
      {
        id: 'cp-sub-2',
        problem_id: 'cp-prob-2',
        user_id: 'demo-user-6',
        language: 'python',
        source_code:
          'import heapq, sys\n\ndef solve():\n    data = list(map(int, sys.stdin.read().split()))\n    n, m = data[0], data[1]\n    adj = [[] for _ in range(n + 1)]\n    idx = 2\n    for _ in range(m):\n        u, v, w = data[idx], data[idx + 1], data[idx + 2]\n        idx += 3\n        adj[u].append((v, w, 0))\n        adj[v].append((u, 2 * w, 1))\n    INF = 10**18\n    dist = [[INF, INF] for _ in range(n + 1)]\n    dist[1][0] = 0\n    pq = [(0, 1, 0)]\n    while pq:\n        d, u, used = heapq.heappop(pq)\n        if d != dist[u][used]: continue\n        for v, w, flip in adj[u]:\n            if used + flip <= 1 and d + w < dist[v][used + flip]:\n                dist[v][used + flip] = d + w\n                heapq.heappush(pq, (d + w, v, used + flip))\n    ans = min(dist[n])\n    print(ans if ans < INF else -1)\n\nsolve()\n',
        program_output: '15',
        claimed_time_complexity: 'O((n + m) log n)',
        claimed_space_complexity: 'O(n + m)',
        approach_notes:
          'Encode reversal usage in state (node, used_flip in {0,1}) and run Dijkstra once.',
        screenshot_urls: [],
        time_complexity_score: null,
        space_complexity_score: null,
        structure_score: null,
        total_score: 0,
        mentor_feedback: '',
        status: 'submitted',
        evaluated_by: null,
        evaluated_at: null,
        created_at: '2026-12-06T11:30:00Z',
        updated_at: '2026-12-06T11:30:00Z',
      },
    ] as CpSubmission[],
    settings: {
      id: true,
      name: 'Open Source Code Camp 2.0',
      starts_at: date,
      ends_at: null,
      registration_open: true,
    },
  };
}
export const DEMO_KEY = 'oscc-preview-v1';
export function loadDemo(): CampData {
  try {
    const saved = localStorage.getItem(DEMO_KEY);
    if (saved) {
      const value = JSON.parse(saved);
      if (
        value?.domains?.length === 3 &&
        ['projects', 'profiles', 'reviews', 'contributions', 'mentors', 'roles'].every((key) =>
          Array.isArray(value[key])
        ) && typeof value.settings?.registration_open === 'boolean'
      ) return { resource_progress: [], announcements: [], cp_problems: [], cp_submissions: [], ...value };
    }
  } catch { /* A blocked or damaged store falls back to a fresh preview. */ }
  return initialDemo();
}
