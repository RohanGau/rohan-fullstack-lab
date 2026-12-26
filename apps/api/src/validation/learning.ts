import Joi from 'joi';
import {
  LEARNING_DIFFICULTY_VALUES,
  LEARNING_GROUP_KEY_PATTERN,
  LEARNING_KEY_PATTERN,
  LEARNING_LIMITS as L,
  LEARNING_PROGRESS_VALUES,
  LEARNING_STATUS_VALUES,
  LEARNING_TRACK_VALUES,
} from '@fullstack-lab/constants';

const key = Joi.string().max(L.KEY_MAX).pattern(LEARNING_KEY_PATTERN);
const groupKey = Joi.string().max(L.KEY_MAX).pattern(LEARNING_GROUP_KEY_PATTERN);
const title = Joi.string().trim().min(1).max(L.TITLE_MAX);
const plainText = Joi.string().allow('').max(L.SECTION_BODY_MAX);
const version = Joi.number().integer().min(0);

const section = Joi.object({
  // A heading is one line: a newline would change how the note splits back into sections.
  title: Joi.string()
    .allow('')
    .max(L.SECTION_TITLE_MAX)
    .pattern(/^[^\r\n]*$/),
  body: Joi.string().allow('').max(L.SECTION_BODY_MAX).required(),
});

const curriculum = Joi.object({
  heading: Joi.string()
    .trim()
    .min(1)
    .max(L.TITLE_MAX * 2)
    .required(),
  source: Joi.string().valid('section', 'overview').required(),
  overview: plainText.default(''),
  glossary: Joi.array()
    .max(L.GLOSSARY_MAX)
    .items(
      Joi.object({
        term: Joi.string()
          .trim()
          .min(1)
          .max(L.TITLE_MAX * 2)
          .required(),
        definition: plainText.default(''),
      })
    )
    .default([]),
  subTopics: Joi.array()
    .max(L.GLOSSARY_MAX)
    .items(
      Joi.object({
        title: Joi.string()
          .allow('')
          .max(L.TITLE_MAX * 2)
          .default(''),
        detail: plainText.default(''),
      })
    )
    .default([]),
  practiceSteps: Joi.array()
    .max(L.PRACTICE_STEPS_MAX)
    .items(
      Joi.object({
        title: Joi.string()
          .allow('')
          .max(L.TITLE_MAX * 2)
          .default(''),
        detail: plainText.default(''),
        evidence: Joi.array()
          .max(L.EVIDENCE_MAX)
          .items(Joi.string().trim().min(1).max(2000))
          .default([]),
        done: Joi.boolean().default(false),
      })
    )
    .default([]),
});

const editable = {
  title,
  group: groupKey,
  order: Joi.number().integer().min(0),
  summary: Joi.string().allow('').trim().max(L.SUMMARY_MAX),
  problem: Joi.string().allow('').max(L.PROBLEM_MAX),
  tags: Joi.array().max(L.TAGS_MAX).items(Joi.string().trim().lowercase().min(1).max(L.TAG_MAX)),
  sections: Joi.array().max(L.SECTIONS_MAX).items(section),
  progress: Joi.string().valid(...LEARNING_PROGRESS_VALUES),
  status: Joi.string().valid(...LEARNING_STATUS_VALUES),
  difficulty: Joi.string()
    .valid(...LEARNING_DIFFICULTY_VALUES)
    .allow(null),
  complexity: Joi.object({
    time: Joi.string().allow('').trim().max(200),
    space: Joi.string().allow('').trim().max(200),
  }).allow(null),
  livesIn: Joi.string().allow('').trim().max(L.SUMMARY_MAX),
  curriculum: curriculum.allow(null),
  needsReview: Joi.boolean(),
};

export const learningItemCreateSchema = Joi.object({
  ...editable,
  track: Joi.string()
    .valid(...LEARNING_TRACK_VALUES)
    .required(),
  key: key.required(),
  title: title.required(),
  group: groupKey.required(),
});

export const learningItemUpdateSchema = Joi.object({
  ...editable,
  version: version.required(),
}).min(2);

export const learningApplyEditsSchema = Joi.object({ version: version.required() });

export const learningReorderSchema = Joi.object({
  version: version.required(),
  groups: Joi.array()
    .max(L.GROUPS_MAX)
    .items(
      Joi.object({
        key: groupKey.required(),
        title: title.required(),
        items: Joi.array().items(Joi.string().hex().length(24)).required(),
      })
    )
    .unique('key')
    .required(),
});

export const learningReleaseCreateSchema = Joi.object({
  notes: Joi.string().allow('').trim().max(L.RELEASE_NOTES_MAX),
  trackVersion: version,
});

export const learningCodeReportSchema = Joi.object({
  commit: Joi.string()
    .pattern(/^[0-9a-f]{7,64}$/i)
    .required(),
  units: Joi.array()
    .max(L.CODE_REPORT_UNITS_MAX)
    .items(Joi.object({ key: key.required(), testsPassing: Joi.boolean().required() }))
    .unique('key')
    .required(),
});
