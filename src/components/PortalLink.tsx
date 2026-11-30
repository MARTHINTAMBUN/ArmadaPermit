import { forwardRef, useCallback } from 'react';
import { Link, useLocation, type LinkProps } from 'react-router-dom';

export function usePortalPath(): (path: string) => string {
  const { pathname } = useLocation();
  const base = pathname === '/admin' || pathname.startsWith('/admin/') ? '/admin' : '/portal';

  return useCallback((path: string) => {
    if (!path.startsWith('/') || path.startsWith('//') || /^\/(admin|portal)(?:[/?#]|$)/.test(path)) return path;
    return path === '/' ? base : `${base}${path}`;
  }, [base]);
}

export const PortalLink = forwardRef<HTMLAnchorElement, LinkProps>(function PortalLink({ to, ...props }, ref) {
  const portalPath = usePortalPath();
  const destination = typeof to === 'string'
    ? portalPath(to)
    : to.pathname ? { ...to, pathname: portalPath(to.pathname) } : to;

  return <Link {...props} to={destination} ref={ref} />;
});
