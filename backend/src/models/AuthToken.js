const { Schema, model } = require('mongoose');

const TOKEN_TYPES = ['email_verification', 'password_reset', 'email_change'];

// Single-use, short-lived, hashed account tokens (email verification, password reset, email
// change). Only the SHA-256 hash is stored; the raw token exists solely in the emailed link.
const authTokenSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: TOKEN_TYPES, required: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  usedAt: Date,
  requestIp: String,
  // Target address for email_change tokens.
  email: String,
}, { timestamps: { createdAt: true, updatedAt: false } });

authTokenSchema.index({ user: 1, type: 1, createdAt: -1 });
// Expired tokens are removed automatically by MongoDB.
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const AuthToken = model('AuthToken', authTokenSchema);
AuthToken.TYPES = TOKEN_TYPES;
module.exports = AuthToken;
