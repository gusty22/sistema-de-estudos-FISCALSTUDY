import type { ConcursoItem } from '../components/concursos/MeusConcursos';

/** Stable request identity allows reconciliation after a committed POST loses its response. */
export async function createOrRecoverContest(payload: Record<string, unknown>): Promise<ConcursoItem> {
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const id = 'concurso-v1-' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const response = await fetch('/api/v1/concursos', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, id })
  });
  if (response.status === 409) {
    const existing = await fetch(`/api/v1/concursos/${encodeURIComponent(id)}`);
    if (existing.ok) {
      const record = await existing.json();
      if (record.id === id && Object.entries(payload).every(([key, value]) =>
        (record[key] ?? null) === (value ?? null))) return record as ConcursoItem;
    }
    throw new Error('Conflito ao cadastrar objetivo. O registro existente difere desta solicitação.');
  }
  if (!response.ok) throw new Error(`Falha ao cadastrar o objetivo no servidor (${response.status}).`);
  const record = await response.json();
  if (record.id !== id) throw new Error('O servidor retornou uma identidade de objetivo inesperada.');
  return record as ConcursoItem;
}
