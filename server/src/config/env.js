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
  const origins =
    env.APP_ORIGINS ??
    (nodeEnv === 'production'
      ? ''
      : 'http://localhost:5173,http://127.0.0.1:5173');
  const appOrigins = origins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (
    !appOrigins.length ||
    appOrigins.length > 8 ||
    appOrigins.some((origin) => {
      try {
        const url = new URL(origin);
        return (
          url.origin !== origin ||
          !['http:', 'https:'].includes(url.protocol) ||
          (nodeEnv === 'production' && url.protocol !== 'https:')
        );
      } catch {
        return true;
      }
    })
  ) {
    throw new Error(
      'APP_ORIGINS must list exact HTTP(S) origins; production requires HTTPS.',
    );
  }
  return Object.freeze({
    nodeEnv,
    appOrigins: Object.freeze([...new Set(appOrigins)]),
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
