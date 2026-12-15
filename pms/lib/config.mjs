export function databaseUrl(env = process.env) {
  return env.DATABASE_URL || env.POSTGRES_URL || '';
}

export function staffEmails(env = process.env) {
  return String(env.PMS_STAFF_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isStaffEmail(email, env = process.env) {
  return staffEmails(env).includes(String(email || '').trim().toLowerCase());
}

export function sessionSecret(env = process.env) {
  return env.PMS_SESSION_SECRET || '';
}

export function devLoginAllowed(env = process.env) {
  return env.PMS_ALLOW_DEV_LOGIN === '1'
    && env.VERCEL_ENV !== 'production'
    && Boolean(env.PMS_DEV_LOGIN_SECRET);
}

export function qwenConfig(env = process.env) {
  return {
    baseUrl: String(env.QWEN_BASE_URL || 'http://127.0.0.1:1234/v1').replace(/\/$/, ''),
    model: env.QWEN_MODEL || 'qwen',
    apiKey: env.QWEN_API_KEY || '',
  };
}

export function googleConfigured(env = process.env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function messengerConfigured(env = process.env) {
  return Boolean(env.META_PAGE_ACCESS_TOKEN && env.META_APP_SECRET && env.META_VERIFY_TOKEN);
}
