import { useLocation } from 'react-router-dom';

export type ManagementBasePath = '/management' | '/executive';

/**
 * Resolves the active leadership workspace base path ('/management' or '/executive').
 * Preserves identical dashboard parity while keeping Executive Director routes scoped under /executive.
 */
export function getManagementBasePath(pathname?: string): ManagementBasePath {
  const path =
    pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '');
  if (path === '/executive' || path.startsWith('/executive/')) {
    return '/executive';
  }
  return '/management';
}

/**
 * Rewrites any '/management...' route path to the active base path ('/executive...' when in /executive workspace).
 */
export function rewriteManagementRoute(route: string, pathname?: string): string {
  const basePath = getManagementBasePath(pathname);
  if (basePath === '/executive' && (route === '/management' || route.startsWith('/management/'))) {
    return `/executive${route.slice('/management'.length)}`;
  }
  return route;
}

/**
 * React hook returning the active leadership workspace base path and helper rewriter.
 */
export function useManagementBasePath() {
  const location = useLocation();
  const basePath = getManagementBasePath(location.pathname);
  const toWorkspaceRoute = (route: string) => rewriteManagementRoute(route, location.pathname);
  return { basePath, toWorkspaceRoute, pathname: location.pathname };
}
