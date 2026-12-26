import { LEARNING_TRACK_VALUES, PERMISSIONS } from '@fullstack-lab/constants';
import type { LearningTrackKey } from '@fullstack-lab/types';
import { Button, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useMemo } from 'react';
import { Can, useCan } from '../access/permissions';
import { SECTIONS } from '../access/sections';
import { useAuth } from '../auth/AuthProvider';
import { TRACK_LABELS, learningConfig, learningListSearch, type LearningItemRow } from './learning';
import { fetchTrack } from './learningApi';
import type { ListState } from './listState';
import { ResourceList } from './ResourceList';

export function LearningScreen() {
  const search = useSearch({ from: SECTIONS.learning.path });
  const navigate = useNavigate();
  const { authorizedFetch } = useAuth();
  const can = useCan();

  const state = useMemo(() => learningListSearch.toState(search), [search]);
  const onStateChange = useCallback(
    (next: ListState) =>
      void navigate({ to: SECTIONS.learning.path, search: learningListSearch.toSearch(next) }),
    [navigate]
  );

  const track = (LEARNING_TRACK_VALUES as readonly string[]).includes(state.filters.track ?? '')
    ? (state.filters.track as LearningTrackKey)
    : undefined;
  const trackQuery = useQuery({
    queryKey: ['learning-track', track],
    queryFn: () => fetchTrack(authorizedFetch, track!),
    enabled: Boolean(track),
  });
  const config = useMemo(() => learningConfig(trackQuery.data?.groups), [trackQuery.data]);

  const open = useCallback(
    (row: LearningItemRow) => void navigate({ to: '/learning/$id', params: { id: row.id } }),
    [navigate]
  );

  return (
    <>
      <ResourceList
        config={config}
        state={state}
        onStateChange={onStateChange}
        onEdit={open}
        onRowClick={open}
        headerActions={
          <Can anyOf={PERMISSIONS.LEARNING_CREATE}>
            <Button variant="contained" component={Link} to="/learning/new">
              New item
            </Button>
          </Can>
        }
      />
      <Stack component="section" aria-label="Tracks" spacing={1} sx={{ px: 3, pb: 3 }}>
        <Typography variant="h6" component="h2">
          Tracks
        </Typography>
        {LEARNING_TRACK_VALUES.map((key) => (
          <Stack key={key} direction="row" spacing={1} alignItems="center">
            <Typography sx={{ minWidth: 110 }}>{TRACK_LABELS[key]}</Typography>
            {can(PERMISSIONS.LEARNING_UPDATE) && (
              <Button size="small" component={Link} to={`/learning/tracks/${key}/order`}>
                Reorder {TRACK_LABELS[key]}
              </Button>
            )}
            <Button size="small" component={Link} to={`/learning/tracks/${key}/releases`}>
              {TRACK_LABELS[key]} releases
            </Button>
          </Stack>
        ))}
      </Stack>
    </>
  );
}
