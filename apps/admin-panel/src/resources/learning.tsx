import {
  API_PATHS,
  LEARNING_PROGRESS_VALUES,
  LEARNING_STATUS_VALUES,
  LEARNING_TRACK_VALUES,
} from '@fullstack-lab/constants';
import type { LearningGroup, LearningItemDto, LearningTrackKey } from '@fullstack-lab/types';
import { Chip } from '@mui/material';
import { createListSearch } from './listSearch';
import type { ResourceConfig, ResourceFilter } from './ResourceList';

/** A list row: the API leaves out the heavy fields; `pendingEditsAt` marks pending edits. */
export type LearningItemRow = Omit<
  LearningItemDto,
  'sections' | 'curriculum' | 'problem' | 'pendingEdits'
>;

export const LEARNING_API = API_PATHS.LEARNING;

export const TRACK_LABELS: Record<LearningTrackKey, string> = {
  js: 'JS',
  dsa: 'DSA',
  architecture: 'Architecture',
};

/** 'in_progress' → 'In progress'. */
export const humanize = (value: string) =>
  value ? value[0]!.toUpperCase() + value.slice(1).replace(/_/g, ' ') : value;

const options = (values: readonly string[], label: (v: string) => string = humanize) =>
  values.map((value) => ({ value, label: label(value) }));

const formatDate = (value: unknown) =>
  value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(String(value))
      )
    : '—';

const chip = (value: string, color: 'success' | 'warning' | 'default') => (
  <Chip size="small" label={humanize(value)} color={color} />
);

const yesNo = (field: string, label: string): ResourceFilter => ({
  field,
  label,
  valueType: 'boolean',
  options: [
    { value: 'true', label: 'Yes' },
    { value: 'false', label: 'No' },
  ],
});

function filters(groups?: readonly LearningGroup[]): ResourceFilter[] {
  return [
    { field: 'q', label: 'Search', exactMatch: false },
    {
      field: 'track',
      label: 'Track',
      options: options(LEARNING_TRACK_VALUES, (v) => TRACK_LABELS[v as LearningTrackKey]),
    },
    groups
      ? {
          field: 'group',
          label: 'Group',
          options: groups.map((g) => ({ value: g.key, label: g.title })),
        }
      : { field: 'group', label: 'Group' },
    { field: 'progress', label: 'Progress', options: options(LEARNING_PROGRESS_VALUES) },
    { field: 'status', label: 'Status', options: options(LEARNING_STATUS_VALUES) },
    yesNo('needsReview', 'Needs review'),
    yesNo('pendingEdits', 'Pending edits'),
  ];
}

/** `groups`: the selected track's groups, offered as the group filter's choices. */
export function learningConfig(groups?: readonly LearningGroup[]): ResourceConfig<LearningItemRow> {
  return {
    title: 'Learning',
    noun: { singular: 'learning item', plural: 'learning items' },
    endpoint: `${LEARNING_API}/items`,
    columns: [
      { field: 'title', header: 'Title', sortable: true, flex: 1.6, minWidth: 200 },
      { field: 'key', header: 'Key', sortable: true, flex: 1.2, minWidth: 160 },
      {
        field: 'track',
        header: 'Track',
        sortable: true,
        flex: 0.7,
        minWidth: 100,
        format: (v) => TRACK_LABELS[v as LearningTrackKey] ?? String(v),
      },
      { field: 'group', header: 'Group', sortable: true, flex: 0.9, minWidth: 120 },
      {
        field: 'progress',
        header: 'Progress',
        sortable: true,
        minWidth: 120,
        renderCell: ({ row }) =>
          chip(row.progress, row.progress === 'done' ? 'success' : 'default'),
      },
      {
        field: 'status',
        header: 'Status',
        sortable: true,
        minWidth: 110,
        renderCell: ({ row }) =>
          chip(
            row.status,
            row.status === 'published' ? 'success' : row.status === 'draft' ? 'warning' : 'default'
          ),
      },
      {
        field: 'needsReview',
        header: 'Flags',
        minWidth: 200,
        renderCell: ({ row }) => (
          <>
            {row.needsReview && <Chip size="small" color="warning" label="Needs review" />}{' '}
            {row.pendingEditsAt && <Chip size="small" color="info" label="Pending edits" />}
          </>
        ),
      },
      { field: 'updatedAt', header: 'Updated', sortable: true, format: formatDate, minWidth: 160 },
    ],
    filters: filters(groups),
    defaultSort: { field: 'updatedAt', order: 'desc' },
    describeRow: (row) => `learning item "${row.title}"`,
    actionsWidth: 80,
  };
}

export const learningListSearch = createListSearch(learningConfig());
