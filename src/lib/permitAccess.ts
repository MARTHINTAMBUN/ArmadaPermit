import type { Permit, Role } from '../types';

interface Viewer { role: Role; organizationId?: string }
export function visiblePermits(permits: Permit[], viewer: Viewer | null): Permit[] {
  if (!viewer) return [];
  if (viewer.role !== 'vendor') return permits;
  return viewer.organizationId ? permits.filter(permit => permit.organizationId === viewer.organizationId) : [];
}
