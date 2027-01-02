import mongoose from 'mongoose';

export function jobModel(connection = mongoose.connection) {
  const schema = new mongoose.Schema(
    {
      vehicleId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Vehicle',
        required: true,
        immutable: true,
      },
      appointmentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Appointment',
        default: null,
        immutable: true,
      },
      mechanicId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
      summary: { type: String, required: true, trim: true, maxlength: 2000 },
      customerNote: { type: String, default: '', trim: true, maxlength: 2000 },
      internalNotes: { type: String, default: '', trim: true, maxlength: 2000 },
      status: {
        type: String,
        enum: ['waiting', 'in_progress', 'completed', 'cancelled'],
        default: 'waiting',
        required: true,
      },
      version: { type: Number, default: 0, min: 0, required: true },
      archivedAt: { type: Date, default: null },
    },
    { timestamps: true, strict: 'throw' },
  );
  schema.index(
    { appointmentId: 1 },
    {
      unique: true,
      partialFilterExpression: { appointmentId: { $type: 'objectId' } },
    },
  );
  schema.index({ mechanicId: 1, status: 1 });
  schema.index({ vehicleId: 1, createdAt: -1 });
  return connection.models.Job || connection.model('Job', schema);
}
