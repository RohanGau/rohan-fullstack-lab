import { Schema, model, HydratedDocument } from 'mongoose';
import { LEARNING_TRACK_VALUES, LEARNING_LIMITS } from '@fullstack-lab/constants';
import type { LearningGroup, LearningTrackKey } from '@fullstack-lab/types';

export interface ILearningTrackDb {
  key: LearningTrackKey;
  title: string;
  description: string;
  repository: string;
  groups: LearningGroup[];
  currentRelease: number | null;
  latestRelease: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type LearningTrackDocument = HydratedDocument<ILearningTrackDb>;

const GroupSchema = new Schema<LearningGroup>(
  {
    key: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true, maxlength: LEARNING_LIMITS.TITLE_MAX },
  },
  { _id: false }
);

const LearningTrackSchema = new Schema<ILearningTrackDb>(
  {
    key: { type: String, required: true, unique: true, enum: LEARNING_TRACK_VALUES },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    repository: { type: String, required: true },
    groups: { type: [GroupSchema], default: [] },
    currentRelease: { type: Number, default: null },
    latestRelease: { type: Number, default: 0 },
    version: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false, strict: true }
);

export default model<ILearningTrackDb>('LearningTrack', LearningTrackSchema);
