import { LEARNING_TRACK_DEFAULTS, LEARNING_TRACK_VALUES } from '@fullstack-lab/constants';
import LearningTrack from '../../models/LearningTrack';

/** Creates any missing track with its defaults; never changes an existing one. Safe on every boot. */
export async function ensureLearningTracks(): Promise<void> {
  for (const key of LEARNING_TRACK_VALUES) {
    await LearningTrack.updateOne(
      { key },
      { $setOnInsert: { key, ...LEARNING_TRACK_DEFAULTS[key], groups: [] } },
      { upsert: true }
    );
  }
}
