export class AuthError extends Error {
  constructor(status, code, message, fields, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfter = retryAfter;
  }
}

export function unauthenticated() {
  return new AuthError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');
}
