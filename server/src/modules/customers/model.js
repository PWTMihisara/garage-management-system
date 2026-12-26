import mongoose from 'mongoose';

export function customerModel(connection = mongoose.connection) {
  const schema = new mongoose.Schema(
    {
      userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      fullName: { type: String, required: true, trim: true, maxlength: 120 },
      email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
        maxlength: 254,
      },
      phone: { type: String, required: true },
      address: { type: String, trim: true, maxlength: 500, default: '' },
      archivedAt: { type: Date, default: null },
      referenceVersion: { type: Number, default: 0, select: false },
    },
    { timestamps: true, strict: 'throw' },
  );
  schema.index(
    { userId: 1 },
    {
      unique: true,
      partialFilterExpression: { userId: { $type: 'objectId' } },
    },
  );
  schema.index({ archivedAt: 1, fullName: 1, _id: 1 });
  return connection.models.Customer || connection.model('Customer', schema);
}
