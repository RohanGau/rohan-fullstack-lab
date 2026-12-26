import { Schema, model, HydratedDocument } from 'mongoose';
import { LEARNING_TRACK_VALUES } from '@fullstack-lab/constants';
import type { LearningReleaseChanges, LearningTrackKey } from '@fullstack-lab/types';

/** Record of a release; the snapshot itself is the immutable JSON object at `objectKey`. */
export interface ILearningReleaseDb {
  track: LearningTrackKey;
  number: number;
  objectKey: string;
  checksum: string;
  itemCount: number;
  changes: LearningReleaseChanges;
  /** Content hash per item key and of the group list, to diff the next release cheaply. */
  itemHashes: Record<string, string>;
  groupsHash: string;
  notes?: string;
  createdBy: string;
  createdAt: Date;
}

export type LearningReleaseDocument = HydratedDocument<ILearningReleaseDb>;

const LearningReleaseSchema = new Schema<ILearningReleaseDb>(
  {
    track: { type: String, required: true, enum: LEARNING_TRACK_VALUES },
    number: { type: Number, required: true, min: 1 },
    objectKey: { type: String, required: true },
    checksum: { type: String, required: true },
    itemCount: { type: Number, required: true },
    changes: {
      added: { type: [String], default: [] },
      removed: { type: [String], default: [] },
      changed: { type: [String], default: [] },
      groups: { type: Boolean, default: false },
    },
    itemHashes: { type: Schema.Types.Mixed, default: {} },
    groupsHash: { type: String, required: true },
    notes: { type: String },
    createdBy: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, strict: true }
);

LearningReleaseSchema.index({ track: 1, number: -1 }, { unique: true });

export default model<ILearningReleaseDb>('LearningRelease', LearningReleaseSchema);
