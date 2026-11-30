// Base address of the app for links in emails.
// NEXTAUTH_URL is not usable for this in production: vercel.json sets it to https://iceerpgeorgia.com,
// a domain that does not exist (sign-in still works because NextAuth on Vercel uses the address the
// request came to). So: APP_BASE_URL when set; on Vercel production the project's production domain
// (VERCEL_PROJECT_PRODUCTION_URL, e.g. ice-erp.vercel.app); on other Vercel deployments their own
// address (VERCEL_URL); locally NEXTAUTH_URL, else http://localhost:3000.
export function getAppBaseUrl(): string {
  const clean = (value: string) => value.trim().replace(/\/+$/, '');
  const withProtocol = (host: string) => (/^https?:\/\//.test(host) ? host : `https://${host}`);

  if (process.env.APP_BASE_URL?.trim()) return clean(process.env.APP_BASE_URL);
  if (process.env.VERCEL) {
    if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
      return clean(withProtocol(process.env.VERCEL_PROJECT_PRODUCTION_URL));
    }
    if (process.env.VERCEL_URL) return clean(withProtocol(process.env.VERCEL_URL));
  }
  if (process.env.NEXTAUTH_URL?.trim()) return clean(process.env.NEXTAUTH_URL);
  return 'http://localhost:3000';
}
