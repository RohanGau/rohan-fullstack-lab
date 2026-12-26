import { LEARNING_ERRORS, LEARNING_GROUP_KEY_PATTERN } from '@fullstack-lab/constants';
import type {
  LearningReorderInput,
  LearningTrackDto,
  LearningTrackKey,
} from '@fullstack-lab/types';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import {
  Alert,
  Button,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import styles from '../routes/Page.module.scss';
import { LEARNING_API, TRACK_LABELS, type LearningItemRow } from './learning';
import {
  LearningApiError,
  explainLearningError,
  fetchTrack,
  fetchTrackItems,
  learningRequest,
} from './learningApi';

interface DraftGroup {
  key: string;
  title: string;
  items: LearningItemRow[];
}

function toDraft(track: LearningTrackDto, items: LearningItemRow[]): DraftGroup[] {
  const groups: DraftGroup[] = track.groups.map((g) => ({ ...g, items: [] }));
  for (const item of [...items].sort((a, b) => a.order - b.order)) {
    let group = groups.find((g) => g.key === item.group);
    if (!group) groups.push((group = { key: item.group, title: item.group, items: [] }));
    group.items.push(item);
  }
  return groups;
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Orders a track's groups and items. Buttons rather than drag and drop, so the keyboard can do it all. */
export function LearningOrderScreen() {
  const { track } = useParams({ from: '/learning/tracks/$track/order' });
  const key = track as LearningTrackKey;
  const { authorizedFetch } = useAuth();
  const queryClient = useQueryClient();
  const data = useQuery({
    queryKey: ['learning-order', key],
    queryFn: async () => {
      const [trackDto, items] = await Promise.all([
        fetchTrack(authorizedFetch, key),
        fetchTrackItems(authorizedFetch, key),
      ]);
      return { track: trackDto, items };
    },
    retry: false,
  });
  const [groups, setGroups] = useState<DraftGroup[]>([]);
  const [version, setVersion] = useState(0);
  const [newKey, setNewKey] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string; reload?: boolean } | null>(
    null
  );

  // Every successful load (including a Reload with nothing new) starts again from the server's order.
  const loaded = data.data;
  useEffect(() => {
    if (!loaded) return;
    setGroups(toDraft(loaded.track, loaded.items));
    setVersion(loaded.track.version);
  }, [loaded, data.dataUpdatedAt]);

  const updateGroup = (index: number, patch: Partial<DraftGroup>) =>
    setGroups(groups.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  const moveItem = (from: number, itemIndex: number, to: number) => {
    const item = groups[from]!.items[itemIndex]!;
    setGroups(
      groups.map((g, i) => {
        if (i === from) return { ...g, items: g.items.filter((_, j) => j !== itemIndex) };
        if (i === to) return { ...g, items: [...g.items, { ...item, group: g.key }] };
        return g;
      })
    );
  };

  const keyProblem = !newKey
    ? null
    : !LEARNING_GROUP_KEY_PATTERN.test(newKey)
      ? 'Letters, digits, - and _, segments separated by /'
      : groups.some((g) => g.key === newKey)
        ? 'This track already has that group'
        : null;

  async function save() {
    setBusy(true);
    setMessage(null);
    const body: LearningReorderInput = {
      version,
      groups: groups.map((g) => ({ key: g.key, title: g.title, items: g.items.map((i) => i.id) })),
    };
    try {
      const result = await learningRequest<{ track: LearningTrackDto; moved: number }>(
        authorizedFetch,
        `/tracks/${key}/order`,
        'PUT',
        body
      );
      setVersion(result.track.version);
      void queryClient.invalidateQueries({ queryKey: [`${LEARNING_API}/items`] });
      void queryClient.invalidateQueries({ queryKey: ['learning-track', key] });
      setMessage({ ok: true, text: `Order saved; ${result.moved} items moved.` });
    } catch (error) {
      const body = error instanceof LearningApiError ? error.body : {};
      const code = error instanceof LearningApiError ? error.code : undefined;
      const ids = (name: string) =>
        ((body[name] as string[] | undefined) ?? []).join(', ') || 'none';
      if (code === LEARNING_ERRORS.VERSION_CONFLICT) {
        setMessage({
          ok: false,
          reload: true,
          text: `This track changed since you loaded it (now v${String(body.currentVersion ?? '?')}). Reload to start from the latest order.`,
        });
      } else if (code === LEARNING_ERRORS.ORDER_MISMATCH) {
        setMessage({
          ok: false,
          reload: true,
          text: `The order does not list the track’s items exactly once (missing: ${ids('missing')}; unknown: ${ids('unknown')}; duplicates: ${ids('duplicates')}). Reload and try again.`,
        });
      } else {
        const text = explainLearningError(error);
        setMessage(text ? { ok: false, text } : null);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.wide}>
      <div className={styles.headerRow}>
        <Typography variant="h4" component="h1">
          Reorder {TRACK_LABELS[key] ?? track}
        </Typography>
        <Button component={Link} to="/learning">
          Back to Learning
        </Button>
      </div>
      {data.isError && <Alert severity="error">Could not load this track.</Alert>}
      {data.isPending && <Typography>Loading…</Typography>}
      {message && (
        <Alert
          severity={message.ok ? 'success' : 'error'}
          action={
            message.reload && (
              <Button color="inherit" size="small" onClick={() => void data.refetch()}>
                Reload
              </Button>
            )
          }
        >
          {message.text}
        </Alert>
      )}

      {groups.map((group, gi) => (
        <Paper
          key={group.key}
          variant="outlined"
          component="section"
          aria-label={`Group ${group.key}`}
          sx={{ p: 2 }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <TextField
              size="small"
              label={`Title of group ${group.key}`}
              value={group.title}
              onChange={(e) => updateGroup(gi, { title: e.target.value })}
              sx={{ flex: 1 }}
            />
            <IconButton
              aria-label={`Move group ${group.key} up`}
              disabled={gi === 0}
              onClick={() => setGroups(move(groups, gi, gi - 1))}
            >
              <ArrowUpward />
            </IconButton>
            <IconButton
              aria-label={`Move group ${group.key} down`}
              disabled={gi === groups.length - 1}
              onClick={() => setGroups(move(groups, gi, gi + 1))}
            >
              <ArrowDownward />
            </IconButton>
          </Stack>
          {group.items.length === 0 && (
            <Typography color="text.secondary" sx={{ mt: 1 }}>
              No items in this group.
            </Typography>
          )}
          <ol>
            {group.items.map((item, ii) => (
              <li key={item.id}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                  <Typography sx={{ flex: 1 }}>
                    {item.title} <code>{item.key}</code>
                  </Typography>
                  <IconButton
                    size="small"
                    aria-label={`Move ${item.key} up`}
                    disabled={ii === 0}
                    onClick={() => updateGroup(gi, { items: move(group.items, ii, ii - 1) })}
                  >
                    <ArrowUpward fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`Move ${item.key} down`}
                    disabled={ii === group.items.length - 1}
                    onClick={() => updateGroup(gi, { items: move(group.items, ii, ii + 1) })}
                  >
                    <ArrowDownward fontSize="small" />
                  </IconButton>
                  <TextField
                    select
                    size="small"
                    label={`Group of ${item.key}`}
                    value={group.key}
                    onChange={(e) =>
                      moveItem(
                        gi,
                        ii,
                        groups.findIndex((g) => g.key === e.target.value)
                      )
                    }
                    sx={{ minWidth: 160 }}
                  >
                    {groups.map((g) => (
                      <MenuItem key={g.key} value={g.key}>
                        {g.title}
                      </MenuItem>
                    ))}
                  </TextField>
                </Stack>
              </li>
            ))}
          </ol>
        </Paper>
      ))}

      {data.data && (
        <>
          <Stack
            direction="row"
            spacing={1}
            alignItems="flex-start"
            component="section"
            aria-label="Add a group"
          >
            <TextField
              size="small"
              label="New group key"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value.trim())}
              error={Boolean(keyProblem)}
              helperText={keyProblem ?? 'e.g. linked-list/palindrome'}
            />
            <TextField
              size="small"
              label="New group title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
            <Button
              disabled={!newKey || !newTitle.trim() || Boolean(keyProblem)}
              onClick={() => {
                setGroups([...groups, { key: newKey, title: newTitle.trim(), items: [] }]);
                setNewKey('');
                setNewTitle('');
              }}
            >
              Add group
            </Button>
          </Stack>
          <Button
            variant="contained"
            disabled={busy}
            onClick={() => void save()}
            sx={{ alignSelf: 'flex-start' }}
          >
            Save order
          </Button>
        </>
      )}
    </section>
  );
}
