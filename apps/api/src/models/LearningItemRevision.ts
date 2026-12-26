import { Schema, Types, model } from 'mongoose';
import { LEARNING_REVISION_ACTION_VALUES, LEARNING_TRACK_VALUES } from '@fullstack-lab/constants';
import type { LearningRevisionActionValue } from '@fullstack-lab/constants';
import type { LearningTrackKey } from '@fullstack-lab/types';

/**
 * Values an item had before an edit, apply, discard, import or delete replaced them, so text
 * overwritten between two releases can still be recovered. Written once, never changed.
 */
export interface ILearningItemRevisionDb {
  item: Types.ObjectId;
  track: LearningTrackKey;
  key: string;
  action: LearningRevisionActionValue;
  version: number;
  before: Record<string, unknown>;
  by: string;
  at: Date;
}

const LearningItemRevisionSchema = new Schema<ILearningItemRevisionDb>(
  {
    item: { type: Schema.Types.ObjectId, required: true },
    track: { type: String, required: true, enum: LEARNING_TRACK_VALUES },
    key: { type: String, required: true },
    action: { type: String, required: true, enum: LEARNING_REVISION_ACTION_VALUES },
    version: { type: Number, required: true },
    before: { type: Schema.Types.Mixed, required: true },
    by: { type: String, required: true },
    at: { type: Date, required: true },
  },
  { versionKey: false, strict: true, minimize: false }
);

LearningItemRevisionSchema.index({ item: 1, at: -1 });
LearningItemRevisionSchema.index({ track: 1, key: 1, at: -1 });

export default model<ILearningItemRevisionDb>('LearningItemRevision', LearningItemRevisionSchema);
