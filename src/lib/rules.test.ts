import { describe, expect, it } from 'vitest';
import { badgesFor, parseRepository, rankAt, safeExternalUrl, slotsUsed, summarize } from './rules';
import { initialDemo } from './demo';

describe('repository verification inputs', () => {
  it('canonicalizes a direct GitHub repository URL', () =>
    expect(parseRepository('https://github.com/builder/camp.git/')).toEqual({
      owner: 'builder',
      name: 'camp',
      url: 'https://github.com/builder/camp',
    }));
  it.each([
    'http://github.com/builder/camp',
    'https://github.com.evil.test/builder/camp',
    'https://github.com@evil.test/builder/camp',
    'https://github.com/builder/camp/issues',
    'https://github.com/builder/camp?q=1',
    'https://github.com/builder/camp#readme',
    'https://github.com:444/builder/camp',
    'javascript:alert(1)',
  ])(
    'rejects a misleading or non-repository URL: %s',
    (url) => expect(() => parseRepository(url)).toThrow(),
  );
  it('rejects unsafe deployment links', () => {
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(safeExternalUrl('http://example.com')).toBeNull();
    expect(safeExternalUrl('https://user:pass@example.com')).toBeNull();
    expect(safeExternalUrl('https://example.com')).toBe('https://example.com/');
  });
});
describe('verified contribution presentation', () => {
  it('counts a repeated PR once and associates users by stable numeric ID', () => {
    const data = initialDemo();
    const rows = summarize([...data.contributions, {
      ...data.contributions[0],
      author_login: 'renamed-builder',
    }]);
    expect(rows.find((p) => p.github_id === 900000)?.merged_prs).toBe(6);
    expect(rows.find((p) => p.github_id === 900000)?.projects_count).toBe(3);
  });
  it('gives equal merge counts equal ranks', () => {
    const rows = [{ github_id: 1, username: 'a', merged_prs: 5, projects_count: 1 }, {
      github_id: 2,
      username: 'b',
      merged_prs: 5,
      projects_count: 1,
    }, { github_id: 3, username: 'c', merged_prs: 2, projects_count: 1 }];
    expect(rows.map((_, i) => rankAt(rows, i))).toEqual([1, 1, 3]);
  });
  it('derives milestones without writable badge state', () => {
    expect(badgesFor().every((b) => !b.earned)).toBe(true);
    expect(
      badgesFor({ github_id: 1, username: 'a', merged_prs: 1, projects_count: 1 }).map((b) =>
        b.earned
      ),
    ).toEqual([true, false, false]);
    expect(
      badgesFor({ github_id: 1, username: 'a', merged_prs: 5, projects_count: 3 }).every((b) =>
        b.earned
      ),
    ).toBe(true);
  });
  it('does not reserve slots for pending proposals', () => {
    const data = initialDemo();
    data.projects[1].status = 'pending';
    expect(slotsUsed(data.projects, 'web-dev')).toBe(1);
  });
});
