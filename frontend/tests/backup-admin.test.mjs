import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBackupRequest,
  listBackupsRequest,
  restoreBackupRequest,
  verifyIntegrityRequest,
} from '../src/utils/backupAdmin.ts';

test('backupAdmin: envia X-FiscalStudy-Admin-Token em todas as rotas de backup e formata sizeBytes', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    const headers = (init && init.headers) || {};
    calls.push({ url: String(url), token: headers['X-FiscalStudy-Admin-Token'] });

    if (String(url).endsWith('/backup/list')) {
      return new Response(JSON.stringify([{ filename: 'b1.db', sizeBytes: 1024 }]), { status: 200 });
    }
    if (String(url).endsWith('/backup/create')) {
      return new Response(
        JSON.stringify({ success: true, filename: 'b2.db', sizeBytes: 2 * 1024 * 1024 }),
        { status: 200 }
      );
    }
    if (String(url).endsWith('/backup/verify')) {
      return new Response(JSON.stringify({ status: 'INTEGRO', healthy: true, message: 'OK' }), { status: 200 });
    }
    if (String(url).endsWith('/backup/restore')) {
      return new Response(
        JSON.stringify({
          success: true,
          status: 'RESTORE_PREPARED',
          requiresRestart: true,
          mainDatabaseUnchanged: true,
          preparedDatabase: 'C:/data/restored_b2.db',
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const list = await listBackupsRequest('secret-token', fakeFetch);
  assert.equal(list.length, 1);

  const created = await createBackupRequest('secret-token', 'antes_tjmg', fakeFetch);
  assert.equal(created.filename, 'b2.db');
  assert.equal(created.sizeFormatted, '2.00 MB');

  const verified = await verifyIntegrityRequest('secret-token', fakeFetch);
  assert.equal(verified.healthy, true);

  const restored = await restoreBackupRequest('secret-token', 'b2.db', fakeFetch);
  assert.equal(restored.resolvedPreparedPath, 'C:/data/restored_b2.db');

  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.token === 'secret-token'));
});

test('backupAdmin: rejeição HTTP 403 exibe mensagem clara de token administrativo', async () => {
  const fakeFetch = async () => new Response('{}', { status: 403 });
  await assert.rejects(
    () => createBackupRequest('', 'manual', fakeFetch),
    /HTTP 403/
  );
});
