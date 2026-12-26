import {
  LEARNING_CODE_TRACKS,
  LEARNING_DIFFICULTY_VALUES,
  LEARNING_ERRORS,
  LEARNING_LIMITS,
  LEARNING_PROGRESS_VALUES,
  LEARNING_STATUS_VALUES,
  LEARNING_TRACK_VALUES,
  PERMISSIONS,
  joinMarkdownSections,
  splitMarkdownSections,
} from '@fullstack-lab/constants';
import type {
  LearningCurriculum,
  LearningItemDto,
  LearningItemRevisionDto,
  LearningProgress,
  LearningStatus,
  LearningTrackKey,
} from '@fullstack-lab/types';
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Can, useCan } from '../access/permissions';
import { useAuth } from '../auth/AuthProvider';
import { ChipListInput } from '../components/ChipListInput';
import { markdownPreviewDocument } from '../lib/markdown';
import styles from '../routes/Page.module.scss';
import { ConfirmDialog } from './ConfirmDialog';
import { LEARNING_API, TRACK_LABELS, humanize } from './learning';
import {
  LearningApiError,
  explainLearningError,
  fetchItem,
  fetchTrack,
  learningRequest,
} from './learningApi';

interface Form {
  title: string;
  key: string;
  track: LearningTrackKey;
  group: string;
  status: LearningStatus;
  progress: LearningProgress;
  tags: string[];
  summary: string;
  difficulty: string;
  time: string;
  space: string;
  livesIn: string;
  problem: string;
  /** The whole Markdown note: its sections joined. */
  note: string;
  curriculum: LearningCurriculum | null;
  needsReview: boolean;
}

/** The item as the Operator edits it: pending edits (null = cleared) over the live fields. */
function toForm(live?: LearningItemDto): Form {
  const item = live && {
    ...live,
    ...Object.fromEntries(
      Object.entries(live.pendingEdits ?? {}).map(([field, value]) => [field, value ?? undefined])
    ),
  };
  return {
    title: item?.title ?? '',
    key: item?.key ?? '',
    track: item?.track ?? 'js',
    group: item?.group ?? '',
    status: item?.status ?? 'draft',
    progress: item?.progress ?? 'todo',
    tags: [...(item?.tags ?? [])],
    summary: item?.summary ?? '',
    difficulty: item?.difficulty ?? '',
    time: item?.complexity?.time ?? '',
    space: item?.complexity?.space ?? '',
    livesIn: item?.livesIn ?? '',
    problem: item?.problem ?? '',
    note: joinMarkdownSections(item?.sections ?? []),
    curriculum: item?.curriculum ? structuredClone(item.curriculum) : null,
    needsReview: Boolean(item?.needsReview),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Only what the Operator changed; `null` clears an optional field. The problem is never trimmed. */
function changes(base: Form, form: Form): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (base.title !== form.title) patch.title = form.title.trim();
  for (const field of [
    'group',
    'status',
    'progress',
    'tags',
    'curriculum',
    'needsReview',
  ] as const) {
    if (!same(base[field], form[field])) patch[field] = form[field];
  }
  for (const field of ['summary', 'livesIn', 'difficulty'] as const) {
    if (base[field] !== form[field]) patch[field] = form[field].trim() || null;
  }
  if (base.problem !== form.problem) patch.problem = form.problem || null;
  if (base.time !== form.time || base.space !== form.space) {
    const time = form.time.trim();
    const space = form.space.trim();
    patch.complexity =
      time || space ? { ...(time ? { time } : {}), ...(space ? { space } : {}) } : null;
  }
  if (base.note !== form.note) patch.sections = form.note ? splitMarkdownSections(form.note) : [];
  return patch;
}

function createBody(form: Form): Record<string, unknown> {
  const patch = changes(toForm(), form);
  for (const [field, value] of Object.entries(patch)) if (value === null) delete patch[field];
  return { ...patch, track: form.track, key: form.key.trim(), title: form.title.trim() };
}

interface Problem {
  message: string;
  reload?: boolean;
}

function explain(error: unknown): Problem | null {
  if (error instanceof LearningApiError) {
    if (error.code === LEARNING_ERRORS.VERSION_CONFLICT) {
      return {
        message: `Someone saved a newer version (v${String(error.body.currentVersion ?? '?')}). Reload to see it; your text stays in the form.`,
        reload: true,
      };
    }
    if (error.code === LEARNING_ERRORS.CODE_NOT_VERIFIED) {
      return {
        message:
          'CI has not reported passing tests for this folder, so it cannot be marked done (or reviewed while done) yet. Push the code, let the repo’s CI report, then try again.',
      };
    }
    if (error.code === LEARNING_ERRORS.UNKNOWN_GROUP) {
      return {
        message:
          'That group does not exist in this track. Pick one of its groups, or add it on the Reorder screen.',
      };
    }
    if (error.code === LEARNING_ERRORS.NO_PENDING_EDITS) {
      return {
        message: 'This item has no pending edits any more. Reload to see it.',
        reload: true,
      };
    }
    if (error.code === LEARNING_ERRORS.DUPLICATE_KEY) {
      return { message: 'This track already has an item with that key.' };
    }
  }
  const message = explainLearningError(error);
  return message ? { message } : null;
}

export function LearningNewScreen() {
  return <LearningItemEditor />;
}

export function LearningEditScreen() {
  const { id } = useParams({ from: '/learning/$id' });
  const { authorizedFetch } = useAuth();
  const item = useQuery({
    queryKey: ['learning-item', id],
    queryFn: () => fetchItem(authorizedFetch, id),
    retry: false,
  });
  if (item.data) return <LearningItemEditor key={id} initial={item.data} />;
  return (
    <section className={styles.page}>
      {item.isError ? (
        <Alert severity="error">
          {item.error instanceof LearningApiError && item.error.status === 404
            ? 'This learning item does not exist (it may have been deleted).'
            : 'Could not load this learning item.'}
        </Alert>
      ) : (
        <Typography>Loading…</Typography>
      )}
      <BackLink />
    </section>
  );
}

function BackLink() {
  return (
    <Button component={Link} to="/learning" sx={{ alignSelf: 'flex-start' }}>
      Back to Learning
    </Button>
  );
}

const monospace = { '& textarea': { fontFamily: 'ui-monospace, monospace', whiteSpace: 'pre' } };

function LearningItemEditor({ initial }: { initial?: LearningItemDto }) {
  const { authorizedFetch } = useAuth();
  const can = useCan();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [item, setItem] = useState(initial);
  const [form, setForm] = useState(() => toForm(initial));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const base = toForm(item);
  const canWrite = can(item ? PERMISSIONS.LEARNING_UPDATE : PERMISSIONS.LEARNING_CREATE);
  const disabled = busy || !canWrite;
  const track = useQuery({
    queryKey: ['learning-track', form.track],
    queryFn: () => fetchTrack(authorizedFetch, form.track),
  });
  const groups = track.data?.groups ?? [];
  const groupOptions =
    form.group && !groups.some((g) => g.key === form.group)
      ? [...groups, { key: form.group, title: form.group }]
      : groups;

  const set = <K extends keyof Form>(field: K, value: Form[K]) =>
    setForm((current) => ({ ...current, [field]: value }));
  const field = (name: 'title' | 'key' | 'summary' | 'livesIn' | 'time' | 'space' | 'problem') => ({
    value: form[name],
    onChange: (e: { target: { value: string } }) => set(name, e.target.value),
    disabled,
    fullWidth: true,
  });

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    setNotice(null);
    try {
      await task();
    } catch (error) {
      setProblem(explain(error));
    } finally {
      setBusy(false);
    }
  }

  const refreshList = () => queryClient.invalidateQueries({ queryKey: [`${LEARNING_API}/items`] });

  const show = (updated: LearningItemDto, text: string) => {
    setItem(updated);
    setForm(toForm(updated));
    queryClient.setQueryData(['learning-item', updated.id], updated);
    void queryClient.invalidateQueries({ queryKey: ['learning-revisions', updated.id] });
    void refreshList();
    setNotice(`${text} (version ${updated.version}).`);
  };

  const save = (event?: FormEvent, next = form) => {
    event?.preventDefault();
    void run(async () => {
      if (!item) {
        const created = await learningRequest<LearningItemDto>(
          authorizedFetch,
          '/items',
          'POST',
          createBody(next)
        );
        void refreshList();
        await navigate({ to: '/learning/$id', params: { id: created.id }, replace: true });
        return;
      }
      const patch = changes(base, next);
      if (Object.keys(patch).length === 0) {
        setNotice('Nothing changed.');
        return;
      }
      const updated = await learningRequest<LearningItemDto>(
        authorizedFetch,
        `/items/${item.id}`,
        'PUT',
        { ...patch, version: item.version }
      );
      show(updated, 'Saved');
    });
  };

  const edits = (apply: boolean) =>
    void run(async () => {
      const path = `/items/${item!.id}/edits`;
      show(
        await (apply
          ? learningRequest<LearningItemDto>(authorizedFetch, `${path}/apply`, 'POST', {
              version: item!.version,
            })
          : learningRequest<LearningItemDto>(
              authorizedFetch,
              `${path}?version=${item!.version}`,
              'DELETE'
            )),
        apply ? 'Edits applied' : 'Edits discarded'
      );
    });

  // Takes the newest version but keeps every field the Operator changed, so nothing typed is lost.
  const reload = () =>
    void run(async () => {
      const fresh = await fetchItem(authorizedFetch, item!.id);
      const merged = toForm(fresh);
      for (const name of Object.keys(form) as (keyof Form)[]) {
        if (!same(form[name], base[name]))
          (merged as unknown as Record<string, unknown>)[name] = form[name];
      }
      setItem(fresh);
      setForm(merged);
      setNotice(`Loaded version ${fresh.version}. Your unsaved changes are still in the form.`);
    });

  const remove = () =>
    void run(async () => {
      setConfirmDelete(false);
      await learningRequest(
        authorizedFetch,
        `/items/${item!.id}?version=${item!.version}`,
        'DELETE'
      );
      void refreshList();
      await navigate({ to: '/learning' });
    });

  const report = item?.codeReport;
  const hasEdits = Object.keys(item?.pendingEdits ?? {}).length > 0;
  const isCodeTrack = LEARNING_CODE_TRACKS.includes(form.track);

  return (
    <section className={styles.wide}>
      <div className={styles.headerRow}>
        <Typography variant="h4" component="h1">
          {item ? item.title : 'New learning item'}
        </Typography>
        <BackLink />
      </div>
      {item && (
        <Typography color="text.secondary">
          {TRACK_LABELS[item.track]} · <code>{item.key}</code> · version {item.version}
        </Typography>
      )}
      {!canWrite && (
        <Alert severity="info">You can read this item; your Role does not allow changing it.</Alert>
      )}

      <Stack component="form" spacing={2} onSubmit={save} noValidate aria-label="Learning item">
        {problem && (
          <Alert
            severity="error"
            action={
              problem.reload && (
                <Button color="inherit" size="small" onClick={reload}>
                  Reload
                </Button>
              )
            }
          >
            {problem.message}
          </Alert>
        )}
        {notice && <Alert severity="success">{notice}</Alert>}
        {hasEdits && (
          <Alert
            severity="warning"
            action={
              canWrite && (
                <>
                  <Button color="inherit" disabled={busy} onClick={() => edits(true)}>
                    Apply edits
                  </Button>
                  <Button color="inherit" disabled={busy} onClick={() => edits(false)}>
                    Discard edits
                  </Button>
                </>
              )
            }
          >
            Unpublished edits by {item!.pendingEditsBy ?? 'an Operator'} at{' '}
            {new Date(item!.pendingEditsAt ?? '').toLocaleString('en-GB')} — the next release keeps
            the published text until you apply them.
          </Alert>
        )}
        {item?.status === 'published' && !hasEdits && (
          <Alert severity="info">
            This item is published: content changes you save wait as pending edits until you apply
            them.
          </Alert>
        )}
        {item?.needsReview && (
          <Alert
            severity="info"
            action={
              canWrite && (
                <Button
                  color="inherit"
                  disabled={busy}
                  onClick={() => save(undefined, { ...form, needsReview: false })}
                >
                  Mark reviewed
                </Button>
              )
            }
          >
            Imported and not reviewed yet: releases show it as in progress at most.
          </Alert>
        )}

        <TextField label="Title" required {...field('title')} />
        {!item && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Select
              label="Track"
              value={form.track}
              disabled={disabled}
              onChange={(value) =>
                setForm((current) => ({ ...current, track: value as LearningTrackKey, group: '' }))
              }
              values={LEARNING_TRACK_VALUES}
              text={(t) => TRACK_LABELS[t as LearningTrackKey]}
            />
            <TextField
              label="Key"
              required
              helperText="The code folder, e.g. core/throttle"
              {...field('key')}
            />
          </Stack>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <Select
            label="Group"
            value={form.group}
            disabled={disabled}
            onChange={(value) => set('group', value)}
            values={groupOptions.map((g) => g.key)}
            text={(key) => groupOptions.find((g) => g.key === key)?.title ?? key}
          />
          <Select
            label="Status"
            value={form.status}
            disabled={disabled}
            onChange={(value) => set('status', value as LearningStatus)}
            values={LEARNING_STATUS_VALUES}
          />
          <Select
            label="Progress"
            value={form.progress}
            disabled={disabled}
            onChange={(value) => set('progress', value as LearningProgress)}
            values={LEARNING_PROGRESS_VALUES}
          />
        </Stack>
        {item && (
          <FormControlLabel
            label="Needs review"
            control={
              <Checkbox
                checked={form.needsReview}
                disabled={disabled}
                onChange={(e) => set('needsReview', e.target.checked)}
              />
            }
          />
        )}
        {isCodeTrack && item && (
          <Alert severity={report?.present && report.testsPassing ? 'success' : 'info'}>
            {report
              ? `CI ${!report.present ? 'did not find this folder' : report.testsPassing ? 'reports passing tests' : 'reports failing tests'} at commit ${report.commit.slice(0, 7)} (${new Date(report.reportedAt).toLocaleString('en-GB')}).`
              : 'CI has not reported on this folder yet.'}
          </Alert>
        )}
        <ChipListInput
          label="Tags"
          values={form.tags}
          onChange={(tags) => set('tags', tags)}
          disabled={disabled}
        />
        <TextField label="Summary" multiline rows={2} {...field('summary')} />
        {form.track === 'dsa' && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Select
              label="Difficulty"
              value={form.difficulty}
              disabled={disabled}
              onChange={(value) => set('difficulty', value)}
              values={['', ...LEARNING_DIFFICULTY_VALUES]}
              text={(d) => (d ? humanize(d) : 'Not set')}
            />
            <TextField label="Time complexity" {...field('time')} />
            <TextField label="Space complexity" {...field('space')} />
          </Stack>
        )}
        {form.track === 'architecture' && (
          <TextField
            label="Lives in"
            helperText="Where this is practised, e.g. a repo path"
            {...field('livesIn')}
          />
        )}
        <TextField
          label="Problem"
          multiline
          rows={8}
          sx={monospace}
          slotProps={{ htmlInput: { maxLength: LEARNING_LIMITS.PROBLEM_MAX, spellCheck: false } }}
          {...field('problem')}
        />

        <Stack direction="row" alignItems="center" justifyContent="space-between">
          <Typography variant="h6" component="h2">
            Note
          </Typography>
          <Button onClick={() => setPreview(!preview)} aria-pressed={preview}>
            {preview ? 'Edit note' : 'Preview'}
          </Button>
        </Stack>
        {preview ? (
          <iframe
            title="Note preview"
            sandbox=""
            srcDoc={markdownPreviewDocument(form.note)}
            style={{ inlineSize: '100%', blockSize: '32rem', border: '1px solid #ccc' }}
          />
        ) : (
          <TextField
            label="Note (Markdown)"
            multiline
            rows={20}
            value={form.note}
            onChange={(e) => set('note', e.target.value)}
            disabled={disabled}
            fullWidth
            sx={monospace}
            slotProps={{ htmlInput: { spellCheck: false } }}
          />
        )}

        {form.curriculum && (
          <Curriculum
            value={form.curriculum}
            disabled={disabled}
            onChange={(next) => set('curriculum', next)}
          />
        )}

        <Stack direction="row" spacing={1}>
          {canWrite && (
            <Button type="submit" variant="contained" disabled={busy}>
              {item ? 'Save changes' : 'Create item'}
            </Button>
          )}
          {item && (
            <Can anyOf={PERMISSIONS.LEARNING_DELETE}>
              <Button color="error" disabled={busy} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </Can>
          )}
        </Stack>
      </Stack>

      {confirmDelete && item && (
        <ConfirmDialog
          title="Delete this learning item?"
          confirmLabel="Delete"
          busy={busy}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={remove}
        >
          This permanently deletes “{item.title}” ({item.key}). Releases already published keep it.
        </ConfirmDialog>
      )}
      {item && <History id={item.id} />}
    </section>
  );
}

function Select({
  label,
  value,
  values,
  text = humanize,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  values: readonly string[];
  text?: (value: string) => string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <TextField
      select
      label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      fullWidth
    >
      {values.map((key) => (
        <MenuItem key={key} value={key}>
          {text(key)}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** Earlier values of the item, loaded when opened; shown as text, never as HTML. */
function History({ id }: { id: string }) {
  const { authorizedFetch } = useAuth();
  const [open, setOpen] = useState(false);
  const revisions = useQuery({
    queryKey: ['learning-revisions', id],
    queryFn: () =>
      learningRequest<LearningItemRevisionDto[]>(authorizedFetch, `/items/${id}/revisions`),
    enabled: open,
  });
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>History</summary>
        {revisions.isError ? (
          <Typography>Could not load the history.</Typography>
        ) : !revisions.data ? (
          <Typography>Loading…</Typography>
        ) : revisions.data.length === 0 ? (
          <Typography>No changes recorded yet.</Typography>
        ) : (
          <ul aria-label="Revisions">
            {revisions.data.map((r) => (
              <li key={r.id}>
                <details>
                  <summary>
                    {humanize(r.action.replace('-', ' '))} by {r.by} ·{' '}
                    {new Date(r.at).toLocaleString('en-GB')} · version {r.version} ·{' '}
                    {Object.keys(r.before).join(', ') || 'no fields'}
                  </summary>
                  <pre style={{ whiteSpace: 'pre-wrap', overflow: 'auto', maxBlockSize: '20rem' }}>
                    {JSON.stringify(r.before, null, 2)}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        )}
      </details>
    </Paper>
  );
}

/** Roadmap text is read-only here; only each practice step's progress and evidence are edited. */
function Curriculum({
  value,
  disabled,
  onChange,
}: {
  value: LearningCurriculum;
  disabled: boolean;
  onChange: (next: LearningCurriculum) => void;
}) {
  const setStep = (index: number, patch: Partial<LearningCurriculum['practiceSteps'][number]>) =>
    onChange({
      ...value,
      practiceSteps: value.practiceSteps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    });
  const list = (title: string, rows: ReactNode[]) =>
    rows.length > 0 && (
      <>
        <Typography variant="subtitle2" component="h3">
          {title}
        </Typography>
        <ul>{rows}</ul>
      </>
    );

  return (
    <Paper variant="outlined" component="section" aria-label="Curriculum" sx={{ p: 2 }}>
      <Typography variant="h6" component="h2">
        Curriculum: {value.heading}
      </Typography>
      {value.overview && <Typography sx={{ my: 1 }}>{value.overview}</Typography>}
      {list(
        'Sub-topics',
        value.subTopics.map((t, i) => (
          <li key={i}>
            <strong>{t.title}</strong>
            {t.detail && `: ${t.detail}`}
          </li>
        ))
      )}
      {list(
        'Glossary',
        value.glossary.map((g, i) => (
          <li key={i}>
            <strong>{g.term}</strong>: {g.definition}
          </li>
        ))
      )}
      {value.practiceSteps.length > 0 && (
        <Typography variant="subtitle2" component="h3">
          Practice steps
        </Typography>
      )}
      <Stack spacing={2}>
        {value.practiceSteps.map((step, i) => (
          <div key={i}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={step.done}
                  disabled={disabled}
                  onChange={(e) => setStep(i, { done: e.target.checked })}
                />
              }
              label={`${step.title ? `${step.title}: ` : ''}${step.detail}`}
            />
            <ChipListInput
              label={`Evidence for step ${i + 1}`}
              values={step.evidence}
              disabled={disabled}
              onChange={(evidence) => setStep(i, { evidence })}
            />
          </div>
        ))}
      </Stack>
    </Paper>
  );
}
