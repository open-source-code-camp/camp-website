import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { DEMO_KEY, initialDemo } from './lib/demo';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});
describe('camp preview workflows', () => {
  it('renders the camp landing page with a clear preview label and domain discovery', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: /Small blocks/ })).toBeTruthy();
    expect(screen.getByText(/Local preview/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Builder’s Village/ }).getAttribute('href')).toBe(
      '/projects?domain=web-dev',
    );
    expect(screen.getByText('Do I need open-source experience?')).toBeTruthy();
  });
  it('places the first-block CTA after the worlds and keeps FAQ at the bottom', () => {
    render(<App />);
    const headings = screen.getAllByRole('heading').map((node) => node.textContent);
    const world = headings.findIndex((text) => text?.includes('Three worlds.'));
    const cta = headings.findIndex((text) => text?.includes('Ready to place'));
    const projects = headings.findIndex((text) => text?.includes('Good projects need'));
    const mentors = headings.findIndex((text) => text?.includes('A little guidance.'));
    const faq = headings.findIndex((text) => text?.includes('A few questions'));
    expect(world).toBeGreaterThan(-1);
    expect(cta).toBeGreaterThan(world);
    expect(projects).toBeGreaterThan(cta);
    expect(mentors).toBeGreaterThan(projects);
    expect(faq).toBeGreaterThan(mentors);
    expect(document.querySelector('#schedule')).toBeTruthy();
    expect(document.querySelector('#rewards')).toBeTruthy();
    expect(document.querySelector('#organisers')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'ABV-IIITM IEEE Student Branch' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'IEEE MP Section' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Unstop' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open on Unstop/ }).getAttribute('href')).toBe(
      'https://unstop.com/o/2TWian8?lb=AfsHY9l&utm_medium=Share&utm_source=abviee29576&utm_campaign=Online_coding_challenge',
    );
    expect(screen.getByRole('heading', { name: 'Direct Entry to Hacksagon Finals' })).toBeTruthy();
    expect(document.querySelector('main > :last-child')?.id).toBe('faq');
  });
  it('filters the directory by domain and search, and clears empty results', async () => {
    window.history.replaceState({}, '', '/projects');
    render(<App />);
    expect(screen.getAllByRole('article')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'AI & Machine Learning' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search projects' }), {
      target: { value: 'nothing-matches' },
    });
    expect(screen.getByText('No projects in this corner yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getAllByRole('article')).toHaveLength(6);
  });
  it('equips starter tools with pointer and keyboard navigation and exposes the related destination', () => {
    render(<App />);
    const inventory = screen.getByRole('toolbar', { name: 'Starter inventory' });
    expect(within(inventory).getAllByRole('button')).toHaveLength(7);
    expect(screen.getByRole('link', { name: 'Explore CP & DSA projects' }).getAttribute('href')).toBe(
      '/projects?domain=cp-dsa',
    );
    const book = within(inventory).getByRole('button', { name: 'Equip Enchanted book' });
    fireEvent.click(book);
    expect(book.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: 'Explore AI projects' }).getAttribute('href')).toBe(
      '/projects?domain=ai-ml',
    );
    fireEvent.keyDown(book, { key: 'ArrowRight' });
    const compass = within(inventory).getByRole('button', { name: 'Equip Explorer’s compass' });
    expect(document.activeElement).toBe(compass);
    expect(compass.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(compass, { key: '7' });
    expect(screen.getByRole('link', { name: 'Open your camp' }).getAttribute('href')).toBe(
      '/dashboard',
    );
    fireEvent.keyDown(inventory, { key: 'ArrowRight' });
    expect(
      within(inventory).getByRole('button', { name: 'Equip Diamond sword' }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
  });
  it('filters the featured quest board and keeps the full-directory link in the selected domain', () => {
    render(<App />);
    const filters = screen.getByRole('group', { name: 'Filter featured projects' });
    expect(screen.getAllByRole('article')).toHaveLength(3);
    fireEvent.click(within(filters).getByRole('button', { name: 'CP & DSA' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Algo Arena' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'DSA Visualizer' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Leaf Lens' })).toBeNull();
    expect(screen.getByRole('link', { name: 'View all projects' }).getAttribute('href')).toBe(
      '/projects?domain=cp-dsa',
    );
    fireEvent.click(within(filters).getByRole('button', { name: 'All worlds' }));
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });
  it('submits, requests changes, resubmits, approves, and publishes a proposal', async () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Register a project' })[0]);
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Project name'), {
      target: { value: 'Camp Tools' },
    });
    fireEvent.change(within(dialog).getByLabelText(/GitHub repository URL/), {
      target: { value: 'https://github.com/you/camp-tools' },
    });
    fireEvent.change(within(dialog).getByLabelText(/What are you building/), {
      target: {
        value:
          'A useful open source toolkit that helps new camp participants find welcoming projects and contribute with confidence.',
      },
    });
    fireEvent.change(within(dialog).getByLabelText('Where can contributors help?'), {
      target: { value: 'Accessibility, testing, and documentation' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit for mentor review' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Awaiting review')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Mentor review' }));
    fireEvent.change(screen.getByLabelText('Feedback for the project owner'), {
      target: { value: 'Please clarify the first contribution tasks.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(screen.getByText('All caught up. Nice building.')).toBeTruthy());
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'participant' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Return to your hub' }));
    expect(screen.getByText('Please clarify the first contribution tasks.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Revise and resubmit' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Resubmit for review' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Mentor review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve project' }));
    await waitFor(() => expect(screen.getByText('All caught up. Nice building.')).toBeTruthy());
    fireEvent.click(screen.getByRole('link', { name: 'Projects' }));
    expect(screen.getByRole('heading', { name: 'Camp Tools' })).toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem(DEMO_KEY)!).projects.find((p: { title: string }) =>
        p.title === 'Camp Tools'
      ).status,
    ).toBe('approved');
  });
  it('updates personal statistics after an explicitly simulated merge', async () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.click(screen.getByRole('button', { name: 'Simulate a merged PR' }));
    expect(screen.getByText('Preview contribution: improve the getting-started guide'))
      .toBeTruthy();
    expect(
      JSON.parse(localStorage.getItem(DEMO_KEY)!).contributions.filter((
        c: { author_login: string },
      ) => c.author_login === 'you'),
    ).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Public profile' }));
    expect(screen.getByText('Unlocked')).toBeTruthy();
  });
  it('keeps starter quests optional and remembers the reading checklist', () => {
    window.history.replaceState({}, '', '/guide');
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as read' })[0]);
    expect(screen.getByText('1 of 5 quests marked read')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('oscc-starter-progress')!)).toEqual([0]);
    expect(screen.getByRole('link', { name: 'Find your first project' })).toBeTruthy();
  });
  it('keeps unauthorized workspaces inaccessible to a participant', () => {
    window.history.replaceState({}, '', '/admin');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    expect(screen.getByText('Camp administrators only.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save camp settings' })).toBeNull();
  });
  it('prevents preview approval when the last slot is already occupied', async () => {
    const data = initialDemo();
    data.domains.find((d) => d.id === 'web-dev')!.capacity = 2;
    data.projects.push({
      ...data.projects[1],
      id: 'pending-preview',
      owner_id: 'demo-self',
      title: 'Waiting for a slot',
      status: 'pending',
      github_repo_id: 99999,
      repo_owner: 'you',
    });
    localStorage.setItem(DEMO_KEY, JSON.stringify(data));
    window.history.replaceState({}, '', '/review');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.click(screen.getByRole('link', { name: 'My camp' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Mentor review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve project' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('This domain is full')
    );
  });
  it('shows mentor and maintainer names on project cards and lets mentors link personal repos and book open slot PRs', async () => {
    window.history.replaceState({}, '', '/projects');
    render(<App />);
    expect(screen.getAllByText(/Mentor:/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Maintainer:/).length).toBeGreaterThan(0);

    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add mentor repository' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Project name'), {
      target: { value: 'Mentor Studio' },
    });
    fireEvent.change(within(dialog).getByLabelText(/GitHub repository URL/), {
      target: { value: 'https://github.com/camp-mentor/mentor-studio' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Thumbnail image URL/), {
      target: { value: 'https://example.com/studio.png' },
    });
    fireEvent.change(within(dialog).getByLabelText(/What are you building/), {
      target: {
        value:
          'A personal open-source repository linked by the domain mentor without copying code.',
      },
    });
    fireEvent.change(within(dialog).getByLabelText('Where can contributors help?'), {
      target: { value: 'Components and docs' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link mentor repository' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Mentor Studio' })).toBeTruthy();

    fireEvent.click(screen.getByRole('link', { name: 'Mentor review' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Accept, Merge & Book Slot' })[0]);
    await waitFor(() =>
      expect(screen.getByText(/Slot #3 booked for @camp-builder/)).toBeTruthy()
    );
  });
  it('renders a 2-section mentor nav without starter quests, toggles mentor/contributor views, and shows a 30-day grid across all roles', () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));

    // Participant / contributor sees 30-day contribution grid and full nav
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getByRole('link', { name: 'Starter quests' })).toBeTruthy();
    const contributorGrid = screen.getByRole('grid', { name: /Last 30 days daily contribution activity/ });
    expect(contributorGrid.querySelectorAll('button[data-date]')).toHaveLength(30);

    // Mentor portal defaults to 2-link nav (Projects & My camp), hides Starter quests, shows repos, open PRs, and 30-day grid
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    expect(within(nav).getAllByRole('link').map((el) => el.textContent)).toEqual([
      'Projects',
      'My camp',
    ]);
    expect(within(nav).queryByRole('link', { name: 'Starter quests' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Repositories you mentor' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your personal mentor repos' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Open pull requests .*across your repos/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Mentor review queue/ })).toBeTruthy();
    expect(
      screen.getByRole('grid', { name: /Last 30 days daily contribution activity/ })
        .querySelectorAll('button[data-date]'),
    ).toHaveLength(30);

    // Mentor can toggle to Contributor view and back
    fireEvent.click(screen.getByRole('button', { name: 'Contributor view' }));
    expect(within(nav).getByRole('link', { name: 'Starter quests' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your patch of the world' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mentor view' }));
    expect(within(nav).queryByRole('link', { name: 'Starter quests' })).toBeNull();

    // Organizer / admin also sees the 30-day daily contribution grid in My camp
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'admin' },
    });
    expect(
      screen.getByRole('grid', { name: /Last 30 days daily contribution activity/ })
        .querySelectorAll('button[data-date]'),
    ).toHaveLength(30);
  });
  it('autofills mentor repository details from a GitHub URL and supports issue linking/creation', async () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add mentor repository' }));

    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/GitHub repository URL/), {
      target: { value: 'https://github.com/camp-mentor/auto-starter' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Fetch from GitHub' }));

    await waitFor(() =>
      expect((within(dialog).getByLabelText('Project name') as HTMLInputElement).value).toBe(
        'Auto Starter',
      )
    );
    expect(
      (within(dialog).getByLabelText(/What are you building/) as HTMLTextAreaElement).value,
    ).toContain('Auto Starter');
    expect(
      within(dialog).getByRole('button', { name: '#2 Improve accessibility and keyboard shortcuts' }),
    ).toBeTruthy();

    fireEvent.click(
      within(dialog).getByLabelText(/Also open a GitHub issue on this repository/),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Link mentor repository' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('heading', { name: 'Auto Starter' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('GitHub issue #101 created');

    fireEvent.click(screen.getByRole('button', { name: /Open issues \(/ }));
    expect(screen.getByText(/#1 Add starter documentation & tests/)).toBeTruthy();
  });
  it('lets mentors score merged PRs in My Camp and excludes mentors from leaderboard', async () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });

    expect(screen.getByRole('heading', { name: /Merged PRs to score/ })).toBeTruthy();
    const scoreSelect = screen.getAllByLabelText('PR quality score')[0];
    const feedbackInput = screen.getAllByLabelText('Mentor feedback note')[0];
    fireEvent.change(scoreSelect, { target: { value: '10' } });
    fireEvent.change(feedbackInput, { target: { value: 'Clean architecture and tests' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save score' })[0]);

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Saved quality score (10/10)')
    );

    // Toggle back to contributor view & open Leaderboard to confirm mentors stay excluded and scores show
    fireEvent.click(screen.getByRole('button', { name: 'Contributor view' }));
    fireEvent.click(screen.getByRole('link', { name: 'Leaderboard' }));
    expect(screen.getByRole('columnheader', { name: 'Quality Score' })).toBeTruthy();
    const boardTable = screen.getByRole('table');
    expect(within(boardTable).queryByRole('link', { name: /camp-mentor/ })).toBeNull();
  });
  it('shows a Setup repo tab in Mentor workspace with step-by-step instructions and snippets', async () => {
    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });

    const setupTab = screen.getByRole('tab', { name: 'Setup repo' });
    fireEvent.click(setupTab);

    expect(screen.getByRole('heading', { name: 'Setup personal repo auto-labeling' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Step 1 .* Create allowed labels on your repo/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Step 2 .* Add \.github\/workflows\/auto-label\.yml/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Step 3 .* Add \.github\/PULL_REQUEST_TEMPLATE\.md/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Step 4 .* Allow pull_request_target in Actions Policies/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copy workflow YAML' }));
    expect(screen.getByRole('button', { name: 'Copied workflow' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Repositories & PRs' }));
    expect(screen.getByRole('heading', { name: 'Repositories you mentor' })).toBeTruthy();
  });
  it('shows repository details on project cards and reveals commits only after opening a project card', () => {
    window.history.replaceState({}, '', '/projects');
    render(<App />);
    expect(screen.queryByRole('heading', { name: 'Recent commits' })).toBeNull();
    expect(screen.getByText(/camp-builder\/|mentor-/)).toBeTruthy();

    const firstCardLink = screen.getAllByRole('link', { name: /Explore / })[0];
    fireEvent.click(firstCardLink);
    expect(screen.getByRole('heading', { name: 'Recent commits' })).toBeTruthy();
    expect(screen.getByText(/set up core project structure and README/)).toBeTruthy();
  });
  it('displays Microsoft Learn plans on /resources, supports Drive screenshot & transcript proofs, protects privacy publicly, and lets admin review', async () => {
    window.history.replaceState({}, '', '/resources');
    render(<App />);

    expect(screen.getByRole('heading', { name: /Learning resources/ })).toBeTruthy();
    expect(screen.getByText('Mandatory for Certificate')).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /Start plan on Microsoft Learn/ });
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      'https://learn.microsoft.com/en-us/plans/p0wyizt710r24r?tab=tab-created&sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
      'https://learn.microsoft.com/en-us/plans/kk2ga2t3jgqx4y?tab=tab-created&sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
      'https://learn.microsoft.com/en-us/plans/xkmyaptkzx1yx5?sharingId=8A048DB5F909289F&wt.mc_id=studentamb_672223',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Explore preview tracker' }));
    fireEvent.change(screen.getByLabelText('Progress status for basic'), {
      target: { value: 'completed' },
    });
    // Completing without proof shows validation error
    fireEvent.click(screen.getAllByRole('button', { name: 'Save progress' })[0]);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Google Drive screenshot URL')
    );

    // Submit Microsoft Learn transcript on basic plan and Drive screenshot on ai-ml plan
    fireEvent.change(screen.getByLabelText('Proof URL for basic'), {
      target: { value: 'https://learn.microsoft.com/en-us/users/camp-builder/transcript/7ozqeb6q9l9965x' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save progress' })[0]);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Resource progress saved')
    );

    fireEvent.change(screen.getByLabelText('Progress status for ai-ml'), {
      target: { value: 'completed' },
    });
    fireEvent.change(screen.getByLabelText('Proof URL for ai-ml'), {
      target: { value: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing' },
    });
    expect(screen.getByText(/Google Drive screenshot detected/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save progress' })[1]);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Resource progress saved')
    );

    // Visit shareable builder profile: public #resources never exposes Drive URL
    fireEvent.click(screen.getByRole('link', { name: /View shareable profile/ }));
    expect(screen.getByRole('heading', { name: 'Microsoft Learn Resources' })).toBeTruthy();
    expect(screen.getAllByText('Completed · awaiting check').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Screenshot proof submitted for organizer verification/)).toBeTruthy();
    expect(document.body.innerHTML).not.toContain('1AbCdEfGhIjKlMnOpQrStUv');

    // Switch to Admin and verify submitted proofs (sees Drive preview, can request fix or verify)
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'admin' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'My camp' }));
    fireEvent.click(screen.getByRole('link', { name: 'Camp settings' }));
    expect(screen.getByRole('heading', { name: /Microsoft Learn & certificate verification/ })).toBeTruthy();
    expect(screen.getByAltText(/Google Drive screenshot proof from @you/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Review note for you ai-ml'), {
      target: { value: 'Crop shows email cut off; please capture full top-right profile card.' },
    });
    const aiCard = screen.getByLabelText('Review note for you ai-ml').closest('.resource-submission-card') as HTMLElement;
    fireEvent.click(within(aiCard).getByRole('button', { name: 'Request fix' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Requested proof update from @you')
    );

    const basicCard = screen.getByLabelText('Review note for you basic').closest('.resource-submission-card') as HTMLElement;
    fireEvent.click(within(basicCard).getByRole('button', { name: 'Verify for certificate' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Verified Basic Foundation Plan for @you')
    );
  });
  it('blocks duplicate open slot-allocation PRs per user in the same domain and cleans them up when primary slot is booked', async () => {
    const seed = initialDemo();
    const webSlot3 = seed.slots!.find((s) => s.id === 'demo-slot-web-dev-3')!;
    seed.slots!.push({
      ...webSlot3,
      id: 'demo-slot-web-dev-4',
      slot_number: 4,
      repo_name: 'web-dev-slot-4',
      repo_url: 'https://github.com/open-source-code-camp/web-dev-slot-4',
      github_repo_id: 850099,
      open_prs: [
        {
          number: 9,
          title: 'Second Web Slot Attempt',
          html_url: 'https://github.com/open-source-code-camp/web-dev-slot-4/pull/9',
          created_at: '2026-12-10T00:00:00Z',
          updated_at: '2026-12-10T00:00:00Z',
          user_login: 'camp-builder',
          user_avatar: '',
          is_slot_allocation: true,
        },
      ],
    });
    localStorage.setItem(DEMO_KEY, JSON.stringify(seed));

    window.history.replaceState({}, '', '/dashboard');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Mentor review' }));

    const duplicateBadge = screen.getAllByText(/Duplicate slot PR — earliest open PR is web-dev-slot-3 #1/)[0];
    expect(duplicateBadge).toBeTruthy();
    const duplicateRow = duplicateBadge.closest('.slot-pr-item') as HTMLElement;
    const duplicateBtn = within(duplicateRow).getByRole('button', { name: /Duplicate slot PR/ }) as HTMLButtonElement;
    expect(duplicateBtn.disabled).toBe(true);

    const primaryBadge = screen.getAllByText(/Primary open PR \(also applied on web-dev-slot-4 #9\)/)[0];
    const primaryRow = primaryBadge.closest('.slot-pr-item') as HTMLElement;
    const primaryBtn = within(primaryRow).getByRole('button', { name: 'Accept, Merge & Book Slot' }) as HTMLButtonElement;
    expect(primaryBtn.disabled).toBe(false);

    // Booking the primary slot removes the same contributor's duplicate PR from web-dev-slot-4
    // while leaving their slot application in ai-ml-slot-3 untouched.
    fireEvent.click(primaryBtn);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Slot #3 booked for @camp-builder')
    );
    expect(screen.queryByText('#9 Second Web Slot Attempt')).toBeNull();
    expect(screen.getByText(/ai-ml-slot-3/)).toBeTruthy();
  });
  it('renders the complete participant handbook with screenshots, copyable label snippets, zoom modal, and cross-links', () => {
    window.history.replaceState({}, '', '/guide');
    render(<App />);

    expect(screen.getByRole('heading', { name: /How Open Source Code Camp 2\.0 works/ })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Guide sections' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Where to find open maintainer slots/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /How to open a slot-allocation PR/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Where to find approved projects/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /How to write labels on regular & weekly challenge PRs/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Microsoft Learn plans & certificate verification/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Tracking PRs, mentor quality scores & Leaderboard/ })).toBeTruthy();

    // All 13 screenshots render cleanly with /guide/ paths
    const guideImages = Array.from(document.querySelectorAll('.handbook-figure img'));
    expect(guideImages).toHaveLength(13);
    expect(guideImages.every((img) => img.getAttribute('src')?.startsWith('/guide/'))).toBe(true);

    // Copy snippet button updates to Copied
    fireEvent.click(screen.getByRole('button', { name: 'Copy slot PR template' }));
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();

    // Zoom modal opens and closes cleanly on screenshot click
    fireEvent.click(screen.getByRole('button', { name: /Enlarge screenshot: 1\. Filling the GitHub PR Template/ }));
    const zoomDialog = screen.getByRole('dialog');
    expect(within(zoomDialog).getByRole('img', { name: '1. Filling the GitHub PR Template' })).toBeTruthy();
    fireEvent.click(within(zoomDialog).getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Cross-links from /projects and /resources point to the guide sections
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.click(within(nav).getByRole('link', { name: 'Projects' }));
    expect(screen.getByRole('link', { name: /How slot PRs & labels work/ }).getAttribute('href')).toBe(
      '/guide#slot-allocation-pr',
    );
    fireEvent.click(within(nav).getByRole('link', { name: 'Resources' }));
    expect(screen.getByRole('link', { name: /See screenshot walkthrough/ }).getAttribute('href')).toBe(
      '/guide#microsoft-learn',
    );
  });
  it('shows the participant guide automatically on first landing and remembers dismissal across visits', () => {
    const firstMount = render(<App />);

    // First-time visitor on / immediately sees the welcome guide modal with quick steps and preview shots
    const welcomeModal = screen.getByRole('dialog');
    expect(within(welcomeModal).getByRole('heading', { name: 'Welcome to Open Source Code Camp 2.0' })).toBeTruthy();
    expect(within(welcomeModal).getByText('Find open maintainer slots')).toBeTruthy();
    expect(within(welcomeModal).getByText('Submit a slot-allocation PR')).toBeTruthy();
    expect(within(welcomeModal).getByRole('link', { name: /Open full illustrated guide/ }).getAttribute('href')).toBe(
      '/guide',
    );

    // Dismissing marks it seen in localStorage and leaves the Hero guide CTA accessible
    fireEvent.click(within(welcomeModal).getByRole('button', { name: 'Got it, continue to camp' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem('oscc-guide-first-visit-seen')).toBe('1');
    expect(screen.getByRole('link', { name: 'Participant guide' }).getAttribute('href')).toBe('/guide');
    firstMount.unmount();

    // Reloading / does not re-open the popup once seen
    const secondMount = render(<App />);
    expect(screen.queryByRole('dialog')).toBeNull();
    secondMount.unmount();

    // Navigating via Open full illustrated guide marks seen and lands on /guide cleanly
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    render(<App />);
    const modal = screen.getByRole('dialog');
    fireEvent.click(within(modal).getByRole('link', { name: /Open full illustrated guide/ }));
    expect(localStorage.getItem('oscc-guide-first-visit-seen')).toBe('1');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: /How Open Source Code Camp 2\.0 works/ })).toBeTruthy();
  });
  it('displays program announcements on Spawn point and lets admins publish, edit, hide, and delete them', async () => {
    // Seed guide as seen so Spawn point interactions are uncluttered
    localStorage.setItem('oscc-guide-first-visit-seen', '1');
    render(<App />);

    const homeAnnouncements = document.querySelector('#announcements') as HTMLElement;
    expect(homeAnnouncements).toBeTruthy();
    expect(within(homeAnnouncements).getByRole('heading', { name: 'Program announcements.' })).toBeTruthy();
    expect(
      within(homeAnnouncements).getByRole('heading', {
        name: 'Phase 1 Slot Booking & Participant Handbook Live',
      }),
    ).toBeTruthy();

    // Admin navigates to /admin to manage announcements
    fireEvent.click(screen.getByRole('link', { name: 'Enter the camp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'admin' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Camp settings' }));

    const adminSection = document.querySelector('#admin-announcements') as HTMLElement;
    expect(within(adminSection).getByRole('heading', { name: 'Program announcements' })).toBeTruthy();

    // Publish a new pinned announcement
    fireEvent.change(within(adminSection).getByLabelText('Announcement title'), {
      target: { value: 'Round 2 Problem Statement Live' },
    });
    fireEvent.change(within(adminSection).getByLabelText('Category'), {
      target: { value: 'deadline' },
    });
    fireEvent.change(within(adminSection).getByLabelText('Announcement message'), {
      target: { value: 'Submit all Round 2 pull requests across approved repositories before Jan 5.' },
    });
    fireEvent.change(within(adminSection).getByLabelText('Optional action link URL'), {
      target: { value: 'https://example.com/round-2' },
    });
    fireEvent.change(within(adminSection).getByLabelText('Optional link button label'), {
      target: { value: 'Read Round 2 prompt' },
    });
    fireEvent.click(within(adminSection).getByLabelText('Pin announcement to top'));
    fireEvent.click(within(adminSection).getByRole('button', { name: 'Publish announcement' }));

    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Announcement published to Spawn Point')
    );
    expect(within(adminSection).getByText('Round 2 Problem Statement Live')).toBeTruthy();

    // Hide the Round 1 default announcement and verify it stays off Spawn point while Round 2 appears
    const hideButtons = within(adminSection).getAllByRole('button', { name: 'Hide from home' });
    fireEvent.click(hideButtons[hideButtons.length - 1]);
    await waitFor(() =>
      expect(within(adminSection).getByText('Hidden')).toBeTruthy()
    );

    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    fireEvent.click(within(nav).getByRole('link', { name: 'Spawn point' }));
    const updatedHomeAnnouncements = document.querySelector('#announcements') as HTMLElement;
    expect(
      within(updatedHomeAnnouncements).getByRole('heading', { name: 'Round 2 Problem Statement Live' }),
    ).toBeTruthy();
    expect(
      within(updatedHomeAnnouncements).getByRole('link', { name: 'Read Round 2 prompt' }).getAttribute('href'),
    ).toBe('https://example.com/round-2');
    expect(
      within(updatedHomeAnnouncements).queryByRole('heading', {
        name: 'Weekly Challenge Round 1 Opens Dec 22',
      }),
    ).toBeNull();

    // Return to Admin and delete the added announcement
    fireEvent.click(within(nav).getByRole('link', { name: 'My camp' }));
    fireEvent.click(screen.getByRole('link', { name: 'Camp settings' }));
    const adminSectionAgain = document.querySelector('#admin-announcements') as HTMLElement;
    fireEvent.click(
      within(adminSectionAgain).getByRole('button', {
        name: 'Delete announcement Round 2 Problem Statement Live',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('Announcement deleted.')
    );
    expect(within(adminSectionAgain).queryByText('Round 2 Problem Statement Live')).toBeNull();
  });
  it('supports CP & DSA Coding Arena auto-judged correctness, simplified submission, editorials, and 40-mark evaluation', async () => {
    localStorage.setItem('oscc-guide-first-visit-seen', '1');
    window.history.replaceState({}, '', '/cp-dsa');
    const firstRender = render(<App />);

    // Guest sees ONLY the problem list (PS titles + Solve links in new tab), not inline statements or Solution studio
    expect(screen.getByRole('heading', { name: 'CP & DSA Coding Arena.' })).toBeTruthy();
    expect(screen.getByText('Balanced Segment Windows')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Solution studio' })).toBeNull();
    expect(screen.queryByText(/unordered_map<long long, int> freq/)).toBeNull();

    const solveLink = screen.getByRole('link', { name: /Solve W1-A Balanced Segment Windows/i });
    expect(solveLink.getAttribute('href')).toBe('/cp-dsa/cp-prob-1');
    expect(solveLink.getAttribute('target')).toBe('_blank');

    // Week-wise filter & search under the tabs filter Problems list accurately
    fireEvent.click(screen.getByRole('button', { name: 'Week 2' }));
    expect(screen.queryByText('Balanced Segment Windows')).toBeNull();
    expect(screen.getByText('Convex Hull Parcel Scheduler')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All weeks' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search problems' }), {
      target: { value: 'Divisor Check' },
    });
    expect(screen.queryByText('Balanced Segment Windows')).toBeNull();
    expect(screen.getByText('Digit Sum & Divisor Check')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Balanced Segment Windows')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Standings/ }));
    const initialStandings = screen.getByRole('table');
    expect(within(initialStandings).getByRole('link', { name: /pine-plays/ })).toBeTruthy();
    expect(within(initialStandings).queryByRole('link', { name: /camp-mentor/ })).toBeNull();

    // Open the dedicated solve page (/cp-dsa/cp-prob-1 as opened in a new tab), test collapsible sidebar, Editorial & Resources, run samples & submit
    firstRender.unmount();
    window.history.replaceState({}, '', '/cp-dsa/cp-prob-1');
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Balanced Segment Windows' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse problem to sidebar' }));
    expect(screen.getByLabelText('Collapsed problem statement sidebar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand problem statement' }));
    expect(screen.getByRole('heading', { name: 'Balanced Segment Windows' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Editorial & Resources/ }));
    expect(screen.getByText(/Week 1 Walkthrough/)).toBeTruthy();
    expect(screen.getByText(/Maintain a two-pointer window/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Problem statement/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Explore preview workspace' }));

    // Submission UI no longer asks for heavy Program output or Additional screenshots
    expect(screen.queryByLabelText('Program / sample output')).toBeNull();
    expect(screen.queryByLabelText(/Upload screenshot/i)).toBeNull();
    expect(screen.queryByLabelText('Google Drive screenshot URL')).toBeNull();

    fireEvent.change(screen.getByLabelText('Programming language'), { target: { value: 'python' } });
    expect(screen.getByText('solution.py')).toBeTruthy();
    expect((screen.getByLabelText('Source code') as HTMLTextAreaElement).value).toContain('def solve()');
    fireEvent.change(screen.getByLabelText('Claimed Time Complexity'), { target: { value: 'O(n)' } });
    fireEvent.change(screen.getByLabelText('Claimed Space Complexity'), { target: { value: 'O(k)' } });
    fireEvent.change(screen.getByLabelText('Source code'), {
      target: { value: 'def solve(arr, k):\n    return 4, 3, 6\nprint(*solve([1,2], 2))' },
    });
    fireEvent.change(screen.getByLabelText('Approach notes (optional)'), {
      target: { value: 'Sliding window keeping distinct count <= k.' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run sample tests' }));
    await waitFor(() =>
      expect(screen.getByText(/Sample #1 · Passed/)).toBeTruthy()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Submit solution' }));
    await waitFor(() =>
      expect(screen.getByText('Submitted · Awaiting review')).toBeTruthy()
    );
    expect(screen.getByText('Auto correctness: 10 / 10')).toBeTruthy();

    // Switch to Mentor view, visit My camp, and jump via CP & DSA Studio button into Problem Bank -> Create Problem
    fireEvent.change(screen.getByRole('combobox', { name: 'View as' }), {
      target: { value: 'mentor' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'My camp' }));
    fireEvent.click(screen.getByRole('link', { name: 'Open CP & DSA Studio' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Published & draft problems/ })).toBeTruthy()
    );
    fireEvent.click(screen.getByRole('tab', { name: '+ Create Problem' }));
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Create coding problem' })).toBeTruthy()
    );
    // Week 1 defaults to easy difficulty cleanly
    expect((screen.getByLabelText('Difficulty') as HTMLSelectElement).value).toBe('easy');

    // Fetch & pre-fill from LeetCode #1, select Basic Math topic preset, and publish a coding problem
    fireEvent.change(screen.getByLabelText('Problem # / code / URL'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Fetch statement' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Problem title') as HTMLInputElement).value).toBe('Two Sum')
    );
    expect((screen.getByLabelText('Problem code') as HTMLInputElement).value).toBe('LC-1');

    fireEvent.change(screen.getByLabelText('Week'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Problem code'), { target: { value: 'W1-C' } });
    fireEvent.change(screen.getByLabelText('Problem title'), {
      target: { value: 'Array Even Pair Count' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Basic Math' }));
    fireEvent.change(screen.getByLabelText('Problem statement'), {
      target: { value: 'Count pairs of array elements whose sum is even.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish problem' }));
    await waitFor(() =>
      expect(screen.getByText('Array Even Pair Count')).toBeTruthy()
    );

    // Publish a weekly editorial Google Doc inside Editorial and Resources
    fireEvent.click(screen.getByRole('tab', { name: /Editorial and Resources/ }));
    fireEvent.click(screen.getByRole('button', { name: /Share PDF \/ Doc/ }));
    fireEvent.change(screen.getByLabelText('Resource type'), { target: { value: 'doc' } });
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Week 1 Complexity Proofs Doc' },
    });
    fireEvent.change(screen.getByLabelText('PDF or Google Docs URL (https://)'), {
      target: { value: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQr/edit' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish editorial PDF / Doc' }));
    await waitFor(() =>
      expect(screen.getByText('Week 1 Complexity Proofs Doc')).toBeTruthy()
    );

    // Open Evaluator tab, filter by Week 1 + search, and grade @you with pre-filled Correctness (10) + Time (10) + Space (9) + Structure (10) = 39/40
    fireEvent.click(screen.getByRole('tab', { name: /Evaluator/ }));
    expect(screen.getByRole('heading', { name: /Submission evaluation queue/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Filter evaluator by week'), {
      target: { value: '1' },
    });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search evaluator submissions' }), {
      target: { value: 'you' },
    });
    expect(screen.getByRole('button', { name: 'Evaluate W1-A for @you' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /@sprout-dev/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Evaluate W1-A for @you' }));
    const reviewDialog = screen.getByRole('dialog');

    expect((within(reviewDialog).getByLabelText('Correctness (0–10)') as HTMLSelectElement).value).toBe('10');
    fireEvent.change(within(reviewDialog).getByLabelText('Time Complexity (0–10)'), {
      target: { value: '10' },
    });
    fireEvent.change(within(reviewDialog).getByLabelText('Space Complexity (0–10)'), {
      target: { value: '9' },
    });
    fireEvent.change(within(reviewDialog).getByLabelText('Overall Structure (0–10)'), {
      target: { value: '10' },
    });
    fireEvent.change(within(reviewDialog).getByLabelText('Mentor feedback'), {
      target: { value: 'Optimal O(n) window and clean structure.' },
    });
    fireEvent.click(within(reviewDialog).getByRole('button', { name: 'Save evaluation' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('status').textContent).toContain('Saved evaluation (39/40) for @you');

    // Verify Standings tab ranks @you #1 with 39/40 above @pine-plays (36) and excludes mentors
    fireEvent.click(screen.getByRole('tab', { name: /Standings/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    fireEvent.click(screen.getByRole('button', { name: 'All weeks' }));
    const updatedStandings = screen.getByRole('table');
    expect(within(updatedStandings).getByRole('link', { name: /you/ })).toBeTruthy();
    expect(within(updatedStandings).getAllByText('39').length).toBeGreaterThanOrEqual(2);
    expect(within(updatedStandings).queryByRole('link', { name: /camp-mentor/ })).toBeNull();

    // Verify /leaderboard?domain=cp-dsa shows 40-mark CP & DSA rubric columns cleanly
    fireEvent.click(screen.getByRole('link', { name: 'Camp Leaderboard' }));
    expect(screen.getByRole('columnheader', { name: 'Correctness' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Avg / 40' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Time' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Space' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Structure' })).toBeTruthy();
  });

  it('displays mentor challenge repositories and their open issues on the Challenges tab', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Challenges' }));

    expect(screen.getByRole('heading', { name: 'Weekly Challenges & Open Issues.' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'MedBrief' })).toBeTruthy();
    expect(screen.getByText('#5')).toBeTruthy();
    expect(
      screen.getByText('[Bug] In-app assistant automation loses track of workflow state and current step'),
    ).toBeTruthy();
    expect(
      screen.getByText('[Performance] Optimize Community loading speed and smooth out UI interactions'),
    ).toBeTruthy();

    // Filter down to a specific issue inside MedBrief
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search challenge projects and issues' }), {
      target: { value: 'assistant' },
    });
    expect(
      screen.getByText('[Bug] In-app assistant automation loses track of workflow state and current step'),
    ).toBeTruthy();
    expect(
      screen.queryByText('[Performance] Optimize Community loading speed and smooth out UI interactions'),
    ).toBeNull();

    // Clear search and click into MedBrief ProjectDetails, which also surfaces open issues
    fireEvent.click(screen.getByRole('button', { name: 'Clear challenge search' }));
    fireEvent.click(screen.getByRole('link', { name: 'MedBrief' }));
    expect(screen.getByRole('heading', { name: /Open GitHub issues/ })).toBeTruthy();
  });
});
