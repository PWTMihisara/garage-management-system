import mongoose from 'mongoose';

export function authModels(connection = mongoose.connection) {
  const { Schema } = mongoose;
  const userSchema = new Schema(
    {
      email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true,
        maxlength: 254,
      },
      displayName: { type: String, required: true, maxlength: 120 },
      passwordHash: { type: String, required: true, select: false },
      role: {
        type: String,
        required: true,
        enum: ['customer', 'mechanic', 'admin'],
      },
      active: { type: Boolean, default: true, required: true },
      sessionVersion: { type: Number, default: 0 },
    },
    { timestamps: true, strict: 'throw' },
  );
  const sessionSchema = new Schema(
    {
      _id: String,
      userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
      csrfToken: { type: String, required: true },
      createdAt: { type: Date, required: true },
      lastSeenAt: { type: Date, required: true },
      absoluteExpiresAt: { type: Date, required: true },
      expiresAt: { type: Date, required: true, expires: 0 },
    },
    { versionKey: false, strict: 'throw' },
  );
  const limitSchema = new Schema(
    {
      _id: String,
      count: { type: Number, required: true },
      expiresAt: { type: Date, required: true, expires: 0 },
    },
    { versionKey: false, strict: 'throw' },
  );
  return {
    User: connection.models.User || connection.model('User', userSchema),
    AuthSession:
      connection.models.AuthSession ||
      connection.model('AuthSession', sessionSchema),
    AuthLimit:
      connection.models.AuthLimit || connection.model('AuthLimit', limitSchema),
  };
}
