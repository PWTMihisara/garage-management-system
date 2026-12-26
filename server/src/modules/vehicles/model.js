import mongoose from 'mongoose';
export function vehicleModel(connection = mongoose.connection) {
  const schema = new mongoose.Schema(
    {
      customerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer',
        required: true,
        immutable: true,
      },
      registrationNumber: {
        type: String,
        required: true,
        match: /^[A-Z0-9]{3,20}$/,
        unique: true,
      },
      make: { type: String, required: true, trim: true, maxlength: 120 },
      model: { type: String, required: true, trim: true, maxlength: 120 },
      year: {
        type: Number,
        default: null,
        min: 1900,
        validate: {
          validator: (value) =>
            value === null ||
            (Number.isInteger(value) &&
              value <= new Date().getUTCFullYear() + 1),
          message: 'Invalid vehicle year.',
        },
      },
      archivedAt: { type: Date, default: null },
      referenceVersion: { type: Number, default: 0, select: false },
    },
    { timestamps: true, strict: 'throw' },
  );
  schema.index({ customerId: 1, archivedAt: 1, registrationNumber: 1 });
  return connection.models.Vehicle || connection.model('Vehicle', schema);
}
