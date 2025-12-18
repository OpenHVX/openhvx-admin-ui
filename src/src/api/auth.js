// src/api/auth.js
import http from '@/api/http';

const ADMIN_PATS = '/v1/admin/auth/pats';
const TENANT_PATS = '/v1/tenant/auth/pats';

export const login = (body) => http.post('/v1/admin/auth/login', body);
export const me    = () => http.get('/v1/admin/auth/me');

// ===== Admin PATs =====
export const listAdminPats = () => http.get(ADMIN_PATS);
export const createAdminPat = (body) => http.post(ADMIN_PATS, body);
export const deleteAdminPat = (patId) =>
  http.delete(`${ADMIN_PATS}/${encodeURIComponent(patId)}`);

// ===== Tenant PATs =====
export const listTenantPats = () => http.get(TENANT_PATS);
export const createTenantPat = (body) => http.post(TENANT_PATS, body);
export const deleteTenantPat = (patId) =>
  http.delete(`${TENANT_PATS}/${encodeURIComponent(patId)}`);
