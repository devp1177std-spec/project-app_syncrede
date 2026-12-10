export const SESSION_COOKIE_NAME = '__session';

export const AUTH_PUBLIC_ROUTES = [
  '/login',
  '/signup',
  '/forgot-password',
  '/splash',
] as const;

/**
 * Returns true if the pathname is an unauthenticated auth/entry route.
 */
export function isAuthEntryRoute(pathname: string): boolean {
  return AUTH_PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

/**
 * Returns true if the pathname is allowed without authentication.
 * Only Home (`/`) and auth entry pages (`/login`, `/signup`, `/forgot-password`, `/splash`)
 * are publicly accessible; all other internal app pages require a session.
 */
export function isPublicAppRoute(pathname: string): boolean {
  if (pathname === '/') return true;
  return isAuthEntryRoute(pathname);
}
