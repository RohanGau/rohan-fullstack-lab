import { LEARNING_ERRORS, LEARNING_LIMITS, PERMISSIONS } from '@fullstack-lab/constants';
import type {
  LearningReleaseDto,
  LearningReleasePreviewDto,
  LearningReleaseResultDto,
  LearningTrackKey,
} from '@fullstack-lab/types';
import { Alert, Box, Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useCan } from '../access/permissions';
import { useAuth } from '../auth/AuthProvider';
import styles from '../routes/Page.module.scss';
import { ConfirmDialog } from './ConfirmDialog';
import { TRACK_LABELS } from './learning';
import {
  LearningApiError,
  describeRebuild,
  explainLearningError,
  learningRequest,
} from './learningApi';

const when = (value: Date | string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value)
  );

function KeyList({ label, keys, hint }: { label: string; keys: string[]; hint?: string }) {
  return (
    <Typography>
      <strong>{label}</strong> ({keys.length}): {keys.length ? keys.join(', ') : 'none'}
      {hint && keys.length > 0 && ` — ${hint}`}
    </Typography>
  );
}

export function LearningReleasesScreen() {
  const { track } = useParams({ from: '/learning/tracks/$track/releases' });
  const key = track as LearningTrackKey;
  const { authorizedFetch } = useAuth();
  const can = useCan();
  const queryClient = useQueryClient();
  const base = `/tracks/${key}/releases`;
  const preview = useQuery({
    queryKey: ['learning-release-preview', key],
    queryFn: () => learningRequest<LearningReleasePreviewDto>(authorizedFetch, `${base}/preview`),
    retry: false,
  });
  const history = useQuery({
    queryKey: ['learning-releases', key],
    queryFn: () => learningRequest<LearningReleaseDto[]>(authorizedFetch, base),
    retry: false,
  });
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [rollingBack, setRollingBack] = useState<LearningReleaseDto | null>(null);
  const canRelease = can(PERMISSIONS.LEARNING_RELEASE);
  const next = (history.data?.[0]?.number ?? 0) + 1;

  const refresh = () =>
    Promise.all([preview.refetch(), history.refetch()]).then(() =>
      queryClient.invalidateQueries({ queryKey: ['learning-track', key] })
    );

  async function run(task: () => Promise<string>, explain: (e: LearningApiError) => string | null) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await task() });
      setNotes('');
    } catch (error) {
      const text =
        (error instanceof LearningApiError ? explain(error) : null) ?? explainLearningError(error);
      setMessage(text ? { ok: false, text } : null);
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  const publish = (trackVersion: number) =>
    run(
      async () => {
        const result = await learningRequest<LearningReleaseResultDto>(
          authorizedFetch,
          base,
          'POST',
          {
            trackVersion,
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          }
        );
        return `Release ${result.release.number} published with ${result.release.itemCount} items. ${describeRebuild(result.rebuild)}`;
      },
      (e) =>
        e.code === LEARNING_ERRORS.VERSION_CONFLICT
          ? 'Items changed after this preview. Check the new preview below, then publish again.'
          : e.code === LEARNING_ERRORS.NOTHING_TO_RELEASE
            ? `Nothing changed since release ${preview.data?.basedOn ?? next - 1}.`
            : e.status === 502
              ? 'The release snapshot could not be stored, so nothing was published. Try again.'
              : null
    );

  const rollback = (release: LearningReleaseDto) =>
    run(
      async () => {
        setRollingBack(null);
        const result = await learningRequest<LearningReleaseResultDto>(
          authorizedFetch,
          `${base}/${release.number}/rollback`,
          'POST'
        );
        return `The site now builds from release ${result.release.number}. ${describeRebuild(result.rebuild)}`;
      },
      (e) =>
        e.status === 502 ? 'The rollback could not reach the snapshot store. Try again.' : null
    );

  const changes = preview.data?.changes;

  return (
    <section className={styles.wide}>
      <div className={styles.headerRow}>
        <Typography variant="h4" component="h1">
          {TRACK_LABELS[key] ?? track} releases
        </Typography>
        <Button component={Link} to="/learning">
          Back to Learning
        </Button>
      </div>
      {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}

      <Paper variant="outlined" component="section" aria-label="Next release" sx={{ p: 2 }}>
        <Stack spacing={1}>
          <Typography variant="h6" component="h2">
            Next release
          </Typography>
          {preview.isError && <Alert severity="error">Could not load the preview.</Alert>}
          {preview.data && changes && (
            <>
              <Typography>
                {preview.data.basedOn
                  ? `Compared with release ${preview.data.basedOn}, the one the site builds from now.`
                  : 'No release yet: this will be the first.'}{' '}
                {preview.data.itemCount} published items.
              </Typography>
              <KeyList label="Added" keys={changes.added} />
              <KeyList label="Removed" keys={changes.removed} />
              <KeyList label="Changed" keys={changes.changed} />
              <Typography>
                <strong>Groups</strong>: {changes.groups ? 'changed' : 'unchanged'}
              </Typography>
              <KeyList
                label="Pending edits"
                keys={preview.data.pendingEdits ?? []}
                hint="not included: unpublished edits"
              />
              <KeyList
                label="Needs review"
                keys={preview.data.needsReview ?? []}
                hint="shown as in progress until reviewed"
              />
              {canRelease && (
                <>
                  <TextField
                    label="Release notes (optional)"
                    multiline
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={busy}
                    slotProps={{ htmlInput: { maxLength: LEARNING_LIMITS.RELEASE_NOTES_MAX } }}
                  />
                  <Button
                    variant="contained"
                    disabled={busy}
                    onClick={() => void publish(preview.data.trackVersion)}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    Publish release {next}
                  </Button>
                </>
              )}
            </>
          )}
        </Stack>
      </Paper>

      <Typography variant="h6" component="h2">
        History
      </Typography>
      {history.isError && <Alert severity="error">Could not load the releases.</Alert>}
      {history.data?.length === 0 && <Typography>No releases yet.</Typography>}
      {Boolean(history.data?.length) && (
        <Box
          component="table"
          sx={{
            borderCollapse: 'collapse',
            '& td, & th': { p: 1, textAlign: 'start', borderBottom: 1, borderColor: 'divider' },
          }}
        >
          <thead>
            <tr>
              <th>Release</th>
              <th>Created</th>
              <th>Items</th>
              <th>Changes</th>
              <th>Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {history.data!.map((release) => (
              <tr key={release.id}>
                <td>
                  {release.number}{' '}
                  {release.current && <Chip size="small" color="success" label="Current" />}
                </td>
                <td>
                  {when(release.createdAt)} by {release.createdBy}
                </td>
                <td>{release.itemCount}</td>
                <td>
                  +{release.changes.added.length} −{release.changes.removed.length} ~
                  {release.changes.changed.length}
                  {release.changes.groups ? ', groups' : ''}
                </td>
                <td>{release.notes ?? ''}</td>
                <td>
                  {!release.current && canRelease && (
                    <Button
                      size="small"
                      disabled={busy}
                      onClick={() => setRollingBack(release)}
                      aria-label={`Roll back to release ${release.number}`}
                    >
                      Roll back to this
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      )}

      {rollingBack && (
        <ConfirmDialog
          title={`Roll back to release ${rollingBack.number}?`}
          confirmLabel="Roll back"
          busy={busy}
          onCancel={() => setRollingBack(null)}
          onConfirm={() => void rollback(rollingBack)}
        >
          The {TRACK_LABELS[key] ?? track} site will build from release {rollingBack.number} again.
          Items edited since stay as they are and appear in the next release.
        </ConfirmDialog>
      )}
    </section>
  );
}
