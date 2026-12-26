import mongoose from 'mongoose';

// Minimal registration dependency for #8; customer CRUD is implemented under #1.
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
      address: { type: String, maxlength: 500 },
      archivedAt: { type: Date, default: null },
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
  return connection.models.Customer || connection.model('Customer', schema);
}
