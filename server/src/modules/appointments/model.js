import mongoose from 'mongoose';
export function appointmentModel(connection = mongoose.connection) {
  const schema = new mongoose.Schema(
    {
      vehicleId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Vehicle',
        required: true,
        immutable: true,
      },
      slotStart: { type: Date, required: true },
      durationMinutes: {
        type: Number,
        default: 60,
        enum: [60],
        required: true,
      },
      serviceDescription: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000,
      },
      status: {
        type: String,
        enum: ['requested', 'confirmed', 'converted', 'cancelled'],
        default: 'requested',
        required: true,
      },
      activeSlot: { type: Boolean, default: true, required: true },
      version: { type: Number, default: 0, min: 0, required: true },
      archivedAt: { type: Date, default: null },
    },
    { timestamps: true, strict: 'throw' },
  );
  schema.index(
    { slotStart: 1 },
    { unique: true, partialFilterExpression: { activeSlot: true } },
  );
  schema.index({ vehicleId: 1, slotStart: 1 });
  return (
    connection.models.Appointment || connection.model('Appointment', schema)
  );
}
