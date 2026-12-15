import { describe, expect, it } from 'vitest';
import { initialDemo } from './demo';
import { previewRead } from './preview-reads';
import type { Contribution } from '../types';

describe('preview mirrors camp read contracts', () => {
  function fixture() {
    const data = initialDemo();
    const [a, b, c] = data.profiles;
    const web = data.projects.find((p) => p.domain_id === 'web-dev')!,
      game = data.projects.find((p) => p.domain_id === 'cp-dsa')!;
    data.contributions = [];
    const add = (id: number, login: string, project = web) =>
      data.contributions.push(
        {
          id: String(data.contributions.length),
          project_id: project.id,
          github_repo_id: project.github_repo_id,
          pr_number: data.contributions.length + 1,
          github_user_id: id,
          author_login: login,
          author_avatar: '',
          title: 'Merge',
          html_url: '',
          merged_at: '2026-12-03T00:00:00Z',
        } satisfies Contribution,
      );
    add(a.github_id, a.username);
    add(a.github_id, a.username);
    add(b.github_id, b.username);
    add(b.github_id, b.username);
    add(c.github_id, c.username);
    add(c.github_id, c.username, game);
    add(9999, 'not-registered');
    add(9999, 'not-registered');
    add(9999, 'not-registered');
    add(data.profiles[3].github_id, 'automation[bot]');
    return { data, a, b, c, web, game, add };
  }
  it('ranks registered contributors before search and pagination with shared tie ranks', () => {
    const { data, c } = fixture();
    const result = previewRead(
      'get_leaderboard',
      { p_domain: 'web-dev' },
      data,
      null,
      'participant',
    );
    expect(result.items.map((row) => row.rank)).toEqual([1, 1, 3]);
    expect(result.total).toBe(3);
    const searched = previewRead(
      'get_leaderboard',
      { p_domain: 'web-dev', p_search: c.username, p_page_size: 1 },
      data,
      null,
      'participant',
    );
    expect(searched.items[0].rank).toBe(3);
    expect(searched.items[0].global_projects_count).toBe(2);
    expect(searched.items[0].global_merged_prs).toBe(2);
    expect(
      previewRead(
        'get_leaderboard',
        { p_domain: 'web-dev', p_page: 2, p_page_size: 1 },
        data,
        null,
        'participant',
      ).items[0],
    ).toEqual(result.items[1]);
  });
  it('attaches pre-registration history by numeric GitHub ID and keeps own-project credit', () => {
    const { data, a, add } = fixture();
    const owned = data.projects.find((p) => p.owner_id === a.id)!;
    add(a.github_id, 'previous-name', owned);
    a.username = 'renamed';
    expect(
      previewRead('get_contributor', { p_username: 'renamed' }, data, null, 'participant').summary
        .merged_prs,
    ).toBe(3);
    expect(
      previewRead('get_contributor', { p_username: 'not-registered' }, data, null, 'participant')
        .registered,
    ).toBe(false);
    data.profiles.push({ ...a, id: 'new-account', github_id: 9999, username: 'joined-later' });
    expect(
      previewRead('get_leaderboard', {}, data, null, 'participant').items.some((row) =>
        row.username === 'joined-later' && row.merged_prs === 3
      ),
    ).toBe(true);
  });
  it('excludes pending projects and merges outside approval/camp dates', () => {
    const { data, web } = fixture();
    data.settings.ends_at = '2026-12-02T00:00:00Z';
    expect(previewRead('get_home_summary', {}, data, null, 'participant').stats.merged_prs).toBe(0);
    data.settings.ends_at = null;
    web.status = 'pending';
    expect(
      previewRead('get_project_details', { p_project: web.id }, data, null, 'participant').project,
    ).toBeNull();
    expect(previewRead('get_leaderboard', { p_domain: 'web-dev' }, data, null, 'participant').total)
      .toBe(0);
  });
  it('excludes mentors from leaderboard and ranks contributors by quality score', () => {
    const { data, a, b } = fixture();
    const mentor = data.profiles.find((p) => p.id === 'demo-user-4')!;
    const web = data.projects.find((p) => p.domain_id === 'web-dev')!;
    data.contributions.push({
      id: 'mentor-pr-1',
      project_id: web.id,
      github_repo_id: web.github_repo_id,
      pr_number: 500,
      github_user_id: mentor.github_id,
      author_login: mentor.username,
      author_avatar: '',
      title: 'Mentor setup PR',
      html_url: '',
      merged_at: '2026-12-03T00:00:00Z',
      quality_score: 10,
    });
    // Give b one high quality score (9) while a keeps 2 unscored PRs
    const bPr = data.contributions.find((item) => item.github_user_id === b.github_id)!;
    bPr.quality_score = 9;
    const board = previewRead('get_leaderboard', { p_domain: 'web-dev' }, data, null, 'participant');
    expect(board.items.some((row) => row.username === mentor.username)).toBe(false);
    expect(board.items[0].username).toBe(b.username);
    expect(board.items[0].quality_score).toBe(9);
    expect(board.items[1].username).toBe(a.username);
    expect(board.items[1].quality_score).toBe(0);
  });
  it('flags duplicate open slot PRs for the same author inside a domain', () => {
    const { data, a } = fixture();
    const mentor = data.profiles.find((p) => p.id === 'demo-user-4')!;
    const existingWebSlot = data.slots!.find((s) => s.domain_id === 'web-dev')!;
    data.slots!.push({
      ...existingWebSlot,
      id: 'demo-slot-web-dev-4',
      slot_number: 4,
      repo_name: 'web-dev-slot-4',
      repo_url: 'https://github.com/open-source-code-camp/web-dev-slot-4',
      github_repo_id: 850099,
      open_prs: [
        {
          number: 9,
          title: 'Second web slot attempt',
          html_url: 'https://github.com/open-source-code-camp/web-dev-slot-4/pull/9',
          created_at: '2026-12-09T00:00:00Z',
          updated_at: '2026-12-09T00:00:00Z',
          user_login: a.username,
          user_avatar: '',
          is_slot_allocation: true,
        },
      ],
    });
    const review = previewRead('list_review_proposals', {}, data, mentor, 'mentor');
    const slot3 = review.slots!.find((s) => s.id === existingWebSlot.id)!;
    const slot4 = review.slots!.find((s) => s.id === 'demo-slot-web-dev-4')!;
    expect(slot3.open_prs![0].duplicate_slot_conflict?.kind).toBe('multiple_open_primary');
    expect(slot4.open_prs![0].duplicate_slot_conflict?.kind).toBe('duplicate_open');
    expect(slot4.open_prs![0].duplicate_slot_conflict?.primary_repo).toBe('web-dev-slot-3');
  });
});
