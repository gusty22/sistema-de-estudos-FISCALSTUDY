export interface BackupCreateResponse {
  success: boolean;
  filename?: string;
  path?: string;
  sizeBytes?: number;
  sizeFormatted?: string;
  message?: string;
  error?: string;
}

export interface BackupRestoreResponse {
  success: boolean;
  status?: string;
  requiresRestart?: boolean;
  mainDatabaseUnchanged?: boolean;
  preparedDatabase?: string;
  restoredPath?: string;
  preparedPath?: string;
  filename?: string;
  message?: string;
  error?: string;
}

export interface IntegrityVerifyResponse {
  status: string;
  healthy: boolean;
  message: string;
}

export function formatBackupBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildAdminHeaders(adminToken: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (adminToken.trim()) {
    headers['X-FiscalStudy-Admin-Token'] = adminToken;
  }
  return headers;
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function adminRejectionMessage(status: number, data: Record<string, unknown>): string {
  if (status === 403) {
    return 'Operação administrativa recusada (HTTP 403). Confira o token administrativo configurado no servidor.';
  }
  const detail = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
  return detail || `Operação administrativa recusada (HTTP ${status}).`;
}

export async function adminFetch(
  url: string,
  adminToken: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const existingHeaders = (init.headers as Record<string, string> | undefined) ?? {};
  const response = await fetchImpl(url, {
    ...init,
    headers: buildAdminHeaders(adminToken, existingHeaders),
  });
  if (!response.ok) {
    const data = await parseJsonSafe(response.clone());
    throw new Error(adminRejectionMessage(response.status, data));
  }
  return response;
}

export async function listBackupsRequest(adminToken: string, fetchImpl: typeof fetch = fetch): Promise<unknown[]> {
  const res = await adminFetch('/api/v1/system/backup/list', adminToken, {}, fetchImpl);
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

export async function createBackupRequest(
  adminToken: string,
  label: string,
  fetchImpl: typeof fetch = fetch
): Promise<BackupCreateResponse & { sizeFormatted: string }> {
  const res = await adminFetch(
    '/api/v1/system/backup/create',
    adminToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: label.trim() || 'MANUAL' }),
    },
    fetchImpl
  );
  const data = (await res.json()) as BackupCreateResponse;
  return {
    ...data,
    sizeFormatted: data.sizeFormatted ?? formatBackupBytes(data.sizeBytes),
  };
}

export async function verifyIntegrityRequest(
  adminToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<IntegrityVerifyResponse> {
  const res = await adminFetch('/api/v1/system/backup/verify', adminToken, { method: 'POST' }, fetchImpl);
  return (await res.json()) as IntegrityVerifyResponse;
}

export async function restoreBackupRequest(
  adminToken: string,
  filename: string,
  fetchImpl: typeof fetch = fetch
): Promise<BackupRestoreResponse & { resolvedPreparedPath: string }> {
  const res = await adminFetch(
    '/api/v1/system/backup/restore',
    adminToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename }),
    },
    fetchImpl
  );
  const data = (await res.json()) as BackupRestoreResponse;
  return {
    ...data,
    resolvedPreparedPath: data.preparedDatabase || data.restoredPath || data.preparedPath || data.filename || filename,
  };
}
