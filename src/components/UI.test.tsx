import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CampProvider } from '../context/CampContext';
import { initialDemo } from '../lib/demo';
import { Avatar, ProjectRepoStats } from './UI';
it('distinguishes zero, pending, disabled and retained GitHub snapshots', () => {
  const project = initialDemo().projects[0];
  const view = render(
    <CampProvider>
      <ProjectRepoStats
        project={{ ...project, stars_count: 0, open_issues_count: 0, has_issues: true }}
      />
    </CampProvider>,
  );
  expect(screen.getByLabelText('0 GitHub stars')).toBeTruthy();
  expect(screen.getByLabelText('0 open issues, excluding pull requests')).toBeTruthy();
  view.rerender(
    <CampProvider>
      <ProjectRepoStats
        project={{ ...project, stars_count: null, open_issues_count: null, has_issues: null }}
      />
    </CampProvider>,
  );
  expect(screen.getByText('Awaiting GitHub sync')).toBeTruthy();
  expect(screen.queryByLabelText('0 GitHub stars')).toBeNull();
  view.rerender(
    <CampProvider>
      <ProjectRepoStats
        project={{
          ...project,
          open_issues_count: null,
          has_issues: false,
          metadata_sync_error: 'Rate limited',
        }}
      />
    </CampProvider>,
  );
  expect(screen.getByLabelText('Issue tracker disabled')).toBeTruthy();
  expect(screen.getByText('Last known counts · refresh delayed')).toBeTruthy();
});
it('uses the real avatar and falls back to initials if the image fails', () => {
  const { container } = render(
    <Avatar username='builder' avatarUrl='https://avatars.githubusercontent.com/u/123' />,
  );
  const image = container.querySelector('img')!;
  expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');
  fireEvent.error(image);
  expect(screen.getByLabelText('builder avatar').textContent).toBe('BU');
});
