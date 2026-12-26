import { Schema, model } from 'mongoose';

/** One row per data migration that has run; its presence stops it running again. */
export interface IDataMigrationDb {
  _id: string;
  appliedAt: Date;
  summary: string;
}

const DataMigrationSchema = new Schema<IDataMigrationDb>(
  {
    _id: { type: String, required: true },
    appliedAt: { type: Date, required: true },
    summary: { type: String, default: '' },
  },
  { versionKey: false }
);

export default model<IDataMigrationDb>('DataMigration', DataMigrationSchema, 'data_migrations');
