import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPath, roleHome } from './auth';
import type { Role } from './types';

const routeCases: { role: Role; allowed: string[]; denied: string[] }[] = [
  { role: 'vendor', allowed: ['/portal', '/portal/', '/portal/pengajuan', '/portal/pengajuan/baru', '/portal/pengajuan/arm-1', '/portal/pengajuan/arm-1/edit', '/portal/permit/arm-1'], denied: ['/admin', '/portal/review/safety', '/portal/review/safety/arm-1', '/portal/pengaturan', '/portal/permit'] },
  { role: 'safety', allowed: ['/portal', '/portal/pengajuan', '/portal/pengajuan/arm-1', '/portal/review/safety', '/portal/review/safety/arm-1', '/portal/permit'], denied: ['/admin', '/portal/pengajuan/baru', '/portal/pengajuan/arm-1/edit', '/portal/review/vendor', '/portal/review/admin'] },
  { role: 'admin', allowed: ['/admin', '/admin/', '/admin/monitoring', '/admin/pengaturan', '/admin/pengajuan/arm-1'], denied: ['/portal', '/portal/pengajuan', '/portal/review/safety', '/administrator'] },
];
for (const { role, allowed, denied } of routeCases) {
  test(`${role} return paths enforce role permissions and reject external redirects`, () => {
    assert.equal(canAccessPath(role, roleHome(role)), true);
    for (const path of allowed) {
      assert.equal(canAccessPath(role, path), true, path);
      assert.equal(canAccessPath(role, `${path}?status=issued#catatan`), true, path);
    }
    for (const path of denied) {
      assert.equal(canAccessPath(role, path), false, path);
      assert.equal(canAccessPath(role, `${path}?status=issued#catatan`), false, path);
    }
    for (const path of ['https://other.example/admin', '//other.example/admin', 'portal/pengajuan', '/portal\\pengajuan', '/admin\\pengaturan', '/login']) assert.equal(canAccessPath(role, path), false, path);
  });
}
