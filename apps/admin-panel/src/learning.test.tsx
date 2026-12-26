import { PERMISSIONS, joinMarkdownSections, splitMarkdownSections } from '@fullstack-lab/constants';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import { fakeAuthApi } from './test/fakeAuthApi';
import { fakeContentApi } from './test/fakeContentApi';
import { installFakeGoogle } from './test/fakeGoogle';
import { TWO_SUM_PROBLEM, fakeLearningApi } from './test/fakeLearningApi';
import { leaveStoredSession, renderPanelAt } from './test/renderPanel';
import { ROLE_ACCESS, type SeededRole } from './test/roles';

function openScreen(role: SeededRole | { roles: string[]; permissions: string[] }, path: string) {
  installFakeGoogle();
  const access = typeof role === 'string' ? ROLE_ACCESS[role] : role;
  const auth = fakeAuthApi({ access });
  fakeContentApi(auth);
  const learning = fakeLearningApi(auth);
  leaveStoredSession(auth.seedRefreshToken());
  renderPanelAt(path);
  return { learning, user: userEvent.setup() };
}

async function choose(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.click(screen.getByLabelText(label));
  await user.click(await screen.findByRole('option', { name: option }));
}

async function replaceText(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string
) {
  await user.clear(field);
  await user.click(field);
  await user.paste(text);
}

const lastBody = (calls: { body?: unknown }[]) => calls.at(-1)?.body;

/** A paragraph whose whole text is `text` (labels are split across elements). */
const line = (text: string) =>
  screen.findByText((_, element) => element?.tagName === 'P' && element.textContent === text);

// Load the lazy screen first, so a slow cold import does not use up the first test's wait.
beforeAll(async () => {
  await import('./resources/LearningScreen');
}, 60_000);

describe('Learning section access', () => {
  it('shows Learning to Operators with learning:read, read-only without the write permissions', async () => {
    openScreen({ roles: ['reader'], permissions: [PERMISSIONS.LEARNING_READ] }, '/admin/learning');

    expect(await screen.findByText('Debounce')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: /main/i });
    expect(within(nav).getByRole('link', { name: 'Learning' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New item' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reorder JS' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'JS releases' })).toBeInTheDocument();
  });

  it('hides Learning from Operators without learning:read', async () => {
    openScreen('viewer', '/admin/');

    const nav = await screen.findByRole('navigation', { name: /main/i });
    expect(within(nav).queryByRole('link', { name: 'Learning' })).not.toBeInTheDocument();
  });
});

describe('Learning list', () => {
  it('filters by track and progress, then opens a row in the editor', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning');
    await screen.findByText('Two Sum');

    await choose(user, 'Track', 'JS');
    await choose(user, 'Progress', 'Done');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(screen.queryByText('Debounce')).not.toBeInTheDocument());
    expect(screen.getByText('Retry with backoff')).toBeInTheDocument();
    expect(screen.queryByText('Two Sum')).not.toBeInTheDocument();
    const query = new URLSearchParams(
      learning.callsTo('GET', '/items?').at(-1)!.path.split('?')[1]
    );
    expect(JSON.parse(query.get('filter')!)).toMatchObject({ track: 'js', progress: 'done' });

    await user.click(screen.getByText('Retry with backoff'));
    expect(
      await screen.findByRole('heading', { name: 'Retry with backoff', level: 1 })
    ).toBeInTheDocument();
  });
});

describe('Learning list review flags', () => {
  it('filters by needs review and pending edits and marks each row', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning');
    const anagram = (await screen.findByText('Valid Anagram')).closest('[role="row"]')!;
    expect(within(anagram as HTMLElement).getByText('Needs review')).toBeInTheDocument();
    const retry = screen.getByText('Retry with backoff').closest('[role="row"]')!;
    expect(within(retry as HTMLElement).getByText('Pending edits')).toBeInTheDocument();

    await choose(user, 'Needs review', 'Yes');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(screen.queryByText('Two Sum')).not.toBeInTheDocument());
    expect(screen.getByText('Valid Anagram')).toBeInTheDocument();
    const filterOf = () =>
      JSON.parse(
        new URLSearchParams(learning.callsTo('GET', '/items?').at(-1)!.path.split('?')[1]).get(
          'filter'
        )!
      ) as unknown;
    expect(filterOf()).toEqual({ needsReview: true });

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await choose(user, 'Pending edits', 'Yes');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(screen.queryByText('Valid Anagram')).not.toBeInTheDocument());
    expect(screen.getByText('Retry with backoff')).toBeInTheDocument();
    expect(filterOf()).toEqual({ pendingEdits: true });
  });
});

describe('Learning pending edits, review and history', () => {
  it('edits over pending values and applies them with the current version', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/js-retry');
    expect(
      await screen.findByText(
        /Unpublished edits by Ada Lovelace at .* — the next release keeps the published text until you apply them\./
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Retry with jitter');
    expect(screen.getByLabelText('Summary')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Apply edits' }));

    expect(await screen.findByText('Edits applied (version 3).')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('POST', '/items/js-retry/edits/apply'))).toEqual({
      version: 2,
    });
    expect(
      screen.getByRole('heading', { name: 'Retry with jitter', level: 1 })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Unpublished edits by/)).not.toBeInTheDocument();
    expect(learning.item('js-retry')).toMatchObject({ title: 'Retry with jitter' });
    expect(learning.item('js-retry')?.summary).toBeUndefined();
  });

  it('discards pending edits, reloading first when someone saved in between', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/js-retry');
    await screen.findByText(/Unpublished edits by Ada Lovelace/);
    learning.bumpItem('js-retry');

    await user.click(screen.getByRole('button', { name: 'Discard edits' }));
    expect(await screen.findByText(/Someone saved a newer version \(v3\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await screen.findByText(/Loaded version 3/);
    await user.click(screen.getByRole('button', { name: 'Discard edits' }));

    expect(await screen.findByText('Edits discarded (version 4).')).toBeInTheDocument();
    expect(learning.callsTo('DELETE', '/items/js-retry/edits').map((c) => c.path)).toEqual([
      expect.stringMatching(/\?version=2$/),
      expect.stringMatching(/\?version=3$/),
    ]);
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Retry with backoff (theirs)');
    expect(screen.getByLabelText('Summary')).toHaveValue('Exponential backoff');
    expect(learning.item('js-retry')?.pendingEdits).toBeUndefined();
  });

  it('flags an item for review and marks it reviewed', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/dsa-two-sum');
    await user.click(await screen.findByRole('checkbox', { name: 'Needs review' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved (version 5).');
    expect(lastBody(learning.callsTo('PUT', '/items/dsa-two-sum'))).toEqual({
      needsReview: true,
      version: 4,
    });

    await user.click(screen.getByRole('button', { name: 'Mark reviewed' }));
    expect(await screen.findByText('Saved (version 6).')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('PUT', '/items/dsa-two-sum'))).toEqual({
      needsReview: false,
      version: 5,
    });
    expect(screen.queryByRole('button', { name: 'Mark reviewed' })).not.toBeInTheDocument();
  });

  it('refuses to mark a done DSA item reviewed without passing CI tests', async () => {
    const { user } = openScreen('content_manager', '/admin/learning/dsa-anagram');
    await user.click(await screen.findByRole('button', { name: 'Mark reviewed' }));

    expect(
      await screen.findByText(/CI has not reported passing tests for this folder/)
    ).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Needs review' })).toBeChecked();
  });

  it('lists revisions and shows earlier values as text', async () => {
    const { user } = openScreen('content_manager', '/admin/learning/js-retry');
    await user.click(await screen.findByText('History'));

    const list = await screen.findByRole('list', { name: 'Revisions' });
    const update = within(list).getByText(
      /^Update by Ada Lovelace · .* · version 1 · summary, tags$/
    );
    expect(
      within(list).getByText(/^Import by import · .* · version 0 · no fields$/)
    ).toBeInTheDocument();

    await user.click(update);
    const earlier = update.parentElement!.querySelector('pre')!;
    expect(earlier).toBeVisible();
    expect(JSON.parse(earlier.textContent!)).toEqual({
      summary: '<img src=x onerror=alert(1)> old',
      tags: ['async'],
    });
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('Learning item editor', () => {
  it('saves only the changed fields with the loaded version, as pending edits once published', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/js-debounce');
    const summary = await screen.findByLabelText('Summary');
    await waitFor(() => expect(summary).toHaveValue('Delay a call until input settles'));
    expect(screen.getByText(/content changes you save wait as pending edits/)).toBeInTheDocument();

    await replaceText(user, summary, 'Wait for quiet');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Saved (version 4).')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('PUT', '/items/js-debounce'))).toEqual({
      summary: 'Wait for quiet',
      version: 3,
    });
    expect(await screen.findByText(/Unpublished edits by Operator Test/)).toBeInTheDocument();
    expect(screen.getByLabelText('Summary')).toHaveValue('Wait for quiet');
    expect(learning.item('js-debounce')).toMatchObject({
      summary: 'Delay a call until input settles',
      pendingEdits: { summary: 'Wait for quiet' },
    });
  });

  it('explains a version conflict and reloads without losing the Operator’s text', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/js-debounce');
    const summary = await screen.findByLabelText('Summary');
    await waitFor(() => expect(summary).toHaveValue('Delay a call until input settles'));

    learning.bumpItem('js-debounce');
    await replaceText(user, summary, 'Mine');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText(
        'Someone saved a newer version (v4). Reload to see it; your text stays in the form.'
      )
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(
      await screen.findByText('Loaded version 4. Your unsaved changes are still in the form.')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Summary')).toHaveValue('Mine');
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Debounce (theirs)');

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Saved (version 5).')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('PUT', '/items/js-debounce'))).toEqual({
      summary: 'Mine',
      version: 4,
    });
  });

  it('says CI has not verified the code when a DSA item is marked done', async () => {
    const { user } = openScreen('content_manager', '/admin/learning/dsa-two-sum');
    expect(await screen.findByText(/def5678/)).toBeInTheDocument();

    await choose(user, 'Progress', 'Done');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText(/CI has not reported passing tests for this folder/)
    ).toBeInTheDocument();
  });

  it('edits the note as one Markdown text and keeps problem whitespace verbatim', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/dsa-two-sum');
    const note = await screen.findByLabelText('Note (Markdown)');
    const problem = screen.getByLabelText('Problem');
    expect(note).toHaveValue(
      joinMarkdownSections([
        { title: '', body: '# Two Sum\n\n' },
        { title: 'Approach', body: 'Use a hash map.\n' },
      ])
    );
    expect(problem).toHaveValue(TWO_SUM_PROBLEM);

    const text = '# Two Sum\n\nIntro.\n\n## Approach\n\nHash map.\n\n## Edge cases\n\n- [] empty\n';
    const statement = '  Indented first line\n\n    nums[i] + nums[j]  \n\n';
    await replaceText(user, note, text);
    await replaceText(user, problem, statement);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('Saved (version 5).');
    expect(lastBody(learning.callsTo('PUT', '/items/dsa-two-sum'))).toEqual({
      problem: statement,
      sections: splitMarkdownSections(text),
      version: 4,
    });
    expect(learning.item('dsa-two-sum')?.problem).toBe(statement);
  });

  it('previews the note in a sandboxed frame with HTML escaped', async () => {
    const { user } = openScreen('content_manager', '/admin/learning/js-debounce');
    const note = await screen.findByLabelText('Note (Markdown)');

    await replaceText(
      user,
      note,
      '# Hi\n\n<script>alert(1)</script> and <img src=x onerror=alert(2)>\n'
    );
    await user.click(screen.getByRole('button', { name: 'Preview' }));

    const frame = screen.getByTitle('Note preview');
    expect(frame).toHaveAttribute('sandbox', '');
    const html = frame.getAttribute('srcdoc')!;
    expect(html).toContain('<h1>Hi</h1>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/<script|<img/i);
    expect(screen.queryByLabelText('Note (Markdown)')).not.toBeInTheDocument();
  });

  it('records practice step progress on an architecture curriculum', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/arch-rendering');
    const curriculum = await screen.findByRole('region', { name: 'Curriculum' });

    await user.click(within(curriculum).getByRole('checkbox', { name: /Profile a page/ }));
    await user.type(
      within(curriculum).getByLabelText('Add evidence for step 1'),
      'https://example.com/trace{Enter}'
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByText('Saved (version 2).');
    const body = lastBody(learning.callsTo('PUT', '/items/arch-rendering')) as {
      curriculum: { practiceSteps: unknown[] };
    };
    expect(Object.keys(body).sort()).toEqual(['curriculum', 'version']);
    expect(body.curriculum.practiceSteps).toEqual([
      {
        title: 'Step 1',
        detail: 'Profile a page.',
        evidence: ['https://example.com/trace'],
        done: true,
      },
    ]);
  });

  it('creates an item in a group of the chosen track, then deletes it with its version', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/new');
    await user.type(await screen.findByLabelText(/^Title/), 'Three Sum');
    await choose(user, 'Track', 'DSA');
    await user.type(screen.getByLabelText(/^Key/), 'arrays/three-sum');
    await choose(user, 'Group', 'Arrays');
    await user.click(screen.getByRole('button', { name: 'Create item' }));

    expect(await screen.findByRole('heading', { name: 'Three Sum', level: 1 })).toBeInTheDocument();
    expect(lastBody(learning.callsTo('POST', '/items'))).toMatchObject({
      track: 'dsa',
      key: 'arrays/three-sum',
      title: 'Three Sum',
      group: 'arrays',
    });

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this learning item?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(learning.item('created-1')).toBeUndefined());
    expect(learning.callsTo('DELETE', '/items/created-1').at(-1)?.path).toMatch(/\?version=1$/);
  });
});

describe('Learning order', () => {
  it('sends every item of the track once with the track version', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/tracks/js/order');
    await user.click(await screen.findByRole('button', { name: 'Move core/throttle up' }));
    await choose(user, 'Group of core/debounce', 'Async');
    await user.click(screen.getByRole('button', { name: 'Save order' }));

    expect(await screen.findByText('Order saved; 2 items moved.')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('PUT', '/tracks/js/order'))).toEqual({
      version: 7,
      groups: [
        { key: 'core', title: 'Core', items: ['js-throttle'] },
        { key: 'async', title: 'Async', items: ['js-retry', 'js-debounce'] },
      ],
    });
  });

  it('asks for a reload when the track changed since it was loaded', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/tracks/js/order');
    await user.click(await screen.findByRole('button', { name: 'Move core/throttle up' }));
    learning.bumpTrack('js');
    await user.click(screen.getByRole('button', { name: 'Save order' }));

    expect(
      await screen.findByText(/This track changed since you loaded it \(now v8\)/)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await user.click(await screen.findByRole('button', { name: 'Save order' }));
    expect(await screen.findByText('Order saved; 0 items moved.')).toBeInTheDocument();
    expect(lastBody(learning.callsTo('PUT', '/tracks/js/order'))).toMatchObject({ version: 8 });
  });
});

describe('Learning releases', () => {
  it('publishes the previewed version, then reports when nothing changed', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/tracks/js/releases');
    const preview = await screen.findByRole('region', { name: 'Next release' });
    expect(await line('Changed (1): async/retry')).toBeInTheDocument();
    expect(
      await line('Pending edits (1): async/retry — not included: unpublished edits')
    ).toBeInTheDocument();

    await user.type(within(preview).getByLabelText('Release notes (optional)'), 'Retry note');
    await user.click(within(preview).getByRole('button', { name: 'Publish release 3' }));

    expect(
      await screen.findByText(
        /Release 3 published with 2 items\. No rebuild was requested \(no GITHUB_DISPATCH_TOKEN\), so the site picks it up on its next build\./
      )
    ).toBeInTheDocument();
    expect(lastBody(learning.callsTo('POST', '/tracks/js/releases'))).toEqual({
      trackVersion: 7,
      notes: 'Retry note',
    });

    await user.click(await screen.findByRole('button', { name: 'Publish release 4' }));
    expect(await screen.findByText('Nothing changed since release 3.')).toBeInTheDocument();
  });

  it('lists items needing review in the preview', async () => {
    openScreen('content_manager', '/admin/learning/tracks/dsa/releases');

    expect(
      await line('Needs review (1): arrays/anagram — shown as in progress until reviewed')
    ).toBeInTheDocument();
    expect(await line('Pending edits (0): none')).toBeInTheDocument();
  });

  it('rolls back to an earlier release after confirmation', async () => {
    const { learning, user } = openScreen('content_manager', '/admin/learning/tracks/js/releases');
    await user.click(await screen.findByRole('button', { name: 'Roll back to release 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Roll back to release 1?' });
    await user.click(within(dialog).getByRole('button', { name: 'Roll back' }));

    expect(
      await screen.findByText(
        /The site now builds from release 1\. The site rebuild was requested\./
      )
    ).toBeInTheDocument();
    expect(learning.callsTo('POST', '/tracks/js/releases/1/rollback')).toHaveLength(1);
    expect(learning.track('js').currentRelease).toBe(1);
  });
});
