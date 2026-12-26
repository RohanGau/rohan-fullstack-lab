import { Schema, model, HydratedDocument } from 'mongoose';
import {
  LEARNING_DIFFICULTY_VALUES,
  LEARNING_LIMITS,
  LEARNING_PROGRESS,
  LEARNING_PROGRESS_VALUES,
  LEARNING_STATUS,
  LEARNING_STATUS_VALUES,
  LEARNING_TRACK_VALUES,
} from '@fullstack-lab/constants';
import type {
  LearningCodeReport,
  LearningItemBase,
  LearningPendingEdits,
} from '@fullstack-lab/types';

export interface ILearningItemDb extends LearningItemBase {
  version: number;
  codeReport?: LearningCodeReport;
  pendingEdits?: LearningPendingEdits;
  pendingEditsAt?: Date;
  pendingEditsBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type LearningItemDocument = HydratedDocument<ILearningItemDb>;

const noId = { _id: false } as const;

const SectionSchema = new Schema(
  {
    title: { type: String, default: '', maxlength: LEARNING_LIMITS.SECTION_TITLE_MAX },
    body: { type: String, default: '', maxlength: LEARNING_LIMITS.SECTION_BODY_MAX },
  },
  noId
);

const CurriculumSchema = new Schema(
  {
    heading: { type: String, required: true },
    source: { type: String, enum: ['section', 'overview'], required: true },
    overview: { type: String, default: '' },
    glossary: { type: [new Schema({ term: String, definition: String }, noId)], default: [] },
    subTopics: { type: [new Schema({ title: String, detail: String }, noId)], default: [] },
    practiceSteps: {
      type: [
        new Schema(
          {
            title: { type: String, default: '' },
            detail: { type: String, default: '' },
            evidence: { type: [String], default: [] },
            done: { type: Boolean, default: false },
          },
          noId
        ),
      ],
      default: [],
    },
  },
  noId
);

const CodeReportSchema = new Schema(
  {
    present: { type: Boolean, required: true },
    testsPassing: { type: Boolean, required: true },
    commit: { type: String, required: true },
    ref: { type: String, required: true },
    reportedAt: { type: Date, required: true },
  },
  noId
);

const LearningItemSchema = new Schema<ILearningItemDb>(
  {
    track: { type: String, required: true, enum: LEARNING_TRACK_VALUES },
    key: { type: String, required: true, trim: true, maxlength: LEARNING_LIMITS.KEY_MAX },
    title: { type: String, required: true, trim: true, maxlength: LEARNING_LIMITS.TITLE_MAX },
    group: { type: String, required: true, trim: true },
    order: { type: Number, required: true, min: 0 },
    summary: { type: String, maxlength: LEARNING_LIMITS.SUMMARY_MAX },
    problem: { type: String, maxlength: LEARNING_LIMITS.PROBLEM_MAX },
    tags: { type: [String], default: [] },
    sections: { type: [SectionSchema], default: [] },
    progress: { type: String, enum: LEARNING_PROGRESS_VALUES, default: LEARNING_PROGRESS.TODO },
    status: { type: String, enum: LEARNING_STATUS_VALUES, default: LEARNING_STATUS.DRAFT },
    difficulty: { type: String, enum: LEARNING_DIFFICULTY_VALUES },
    complexity: { type: new Schema({ time: String, space: String }, noId) },
    livesIn: { type: String },
    curriculum: { type: CurriculumSchema },
    codeReport: { type: CodeReportSchema },
    needsReview: { type: Boolean, default: false },
    // Validated by the API's Joi schema before it is stored; applied with runValidators.
    pendingEdits: { type: Schema.Types.Mixed },
    pendingEditsAt: { type: Date },
    pendingEditsBy: { type: String },
    version: { type: Number, default: 1 },
  },
  { timestamps: true, versionKey: false, strict: true }
);

LearningItemSchema.index({ track: 1, key: 1 }, { unique: true });
LearningItemSchema.index({ track: 1, group: 1, order: 1 });

export default model<ILearningItemDb>('LearningItem', LearningItemSchema);
