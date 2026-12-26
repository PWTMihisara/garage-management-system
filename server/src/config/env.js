function integer(value, fallback, name, min, max) {
  const input = value ?? String(fallback);
  if (!/^\d+$/.test(input)) throw new Error(`${name} must be an integer.`);
  const number = Number(input);
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return number;
}

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test or production.');
  }
  const mongoUri = env.MONGODB_URI;
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\/\S+$/.test(mongoUri)) {
    throw new Error('Set MONGODB_URI to a valid MongoDB connection string.');
  }
  const host = env.HOST ?? '127.0.0.1';
  if (!host.trim() || /\s/.test(host)) {
    throw new Error('HOST must be a non-empty hostname or IP address.');
  }
  return Object.freeze({
    nodeEnv,
    host,
    port: integer(env.PORT, 3000, 'PORT', 1, 65535),
    mongoUri,
    mongoTimeoutMs: integer(
      env.MONGODB_TIMEOUT_MS,
      5000,
      'MONGODB_TIMEOUT_MS',
      100,
      30000,
    ),
  });
}
