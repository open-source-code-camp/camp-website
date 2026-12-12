import type { CampData, Contribution, Domain, DomainSlot, Project } from '../types';

export const domains: Domain[] = [
  {
    id: 'web-dev',
    name: 'Web Development',
    biome: 'Builder’s Village',
    description:
      'Craft the web, one component at a time. Build tools that make everyday life a little better.',
    capacity: 12,
  },
  {
    id: 'game-dev',
    name: 'Game Development',
    biome: 'Arcade Valley',
    description:
      'Turn a small idea into a world worth exploring. Make games that bring people together.',
    capacity: 12,
  },
  {
    id: 'ai-ml',
    name: 'AI & Machine Learning',
    biome: 'Circuit Caverns',
    description:
      'Dig into data, experiment with models, and discover what a little intelligence can do.',
    capacity: 12,
  },
];
const seeds = [
  [
    'pixel-garden',
    'Pixel Garden',
    'game-dev',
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
    'tiny-arcade',
    'Tiny Arcade',
    'game-dev',
    'A collection of small, keyboard-friendly web games. Build a puzzle, improve the game launcher, or help test on different devices.',
    ['JavaScript', 'HTML'],
    'Game design, browser testing, and documentation',
    'pine-plays',
  ],
  [
    'good-first-map',
    'Good First Map',
    'web-dev',
    'An interactive map of beginner-friendly open-source resources. Bring your curiosity and help improve filtering, content, and map interactions.',
    ['React', 'CSS'],
    'UI design, content, and testing',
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
      { user_id: 'demo-mentor-3', domain_id: 'game-dev' },
    ],
    roles: [
      { user_id: 'demo-user-4', role: 'mentor' },
      { user_id: 'demo-mentor-2', role: 'mentor' },
      { user_id: 'demo-mentor-3', role: 'mentor' },
      { user_id: 'demo-admin', role: 'admin' },
    ],
    slots,
    settings: {
      id: true,
      name: 'Open Source Code Camp',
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
      ) return value;
    }
  } catch { /* A blocked or damaged store falls back to a fresh preview. */ }
  return initialDemo();
}
