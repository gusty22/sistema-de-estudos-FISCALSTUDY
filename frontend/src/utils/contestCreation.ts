import type { ConcursoItem } from '../components/concursos/MeusConcursos';

export interface ContestCreationOperation {
  current: { id: string; canonical: string; result?: ConcursoItem } | null;
}

async function serverMessage(response: Response): Promise<string> {
  try {
    const error = await response.clone().json();
    return typeof error?.message === 'string' ? error.message : '';
  } catch {
    return response.text().catch(() => '');
  }
}

/** Identity belongs to a frozen operation, never to reusable contest metadata. */
export async function createOrRecoverContest(payload: Record<string, unknown>, operation: ContestCreationOperation, plan: unknown): Promise<ConcursoItem> {
  const canonical = JSON.stringify({ payload, plan });
  if (!operation.current) operation.current = { id: 'concurso-' + crypto.randomUUID(), canonical };
  if (operation.current.canonical !== canonical) {
    throw new Error('Existe um cadastro pendente com outro conteúdo. Retome o conteúdo original antes de tentar novamente.');
  }
  if (operation.current.result) return operation.current.result;
  const id = operation.current.id;
  const response = await fetch('/api/v1/concursos', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, id })
  });
  if (response.status === 409) {
    const existing = await fetch(`/api/v1/concursos/${encodeURIComponent(id)}`);
    if (existing.ok) {
      const record = await existing.json();
      if (record.id === id && Object.entries(payload).every(([key, value]) =>
        (record[key] ?? null) === (value ?? null))) {
          operation.current.result = record as ConcursoItem;
          return operation.current.result;
        }
    }
    const detail = await serverMessage(response);
    throw new Error(`Conflito ao cadastrar objetivo (HTTP 409). ${detail || 'O registro existente difere desta solicitação.'}`);
  }
  if (!response.ok) throw new Error(await serverMessage(response) || `Falha ao cadastrar o objetivo no servidor (HTTP ${response.status}).`);
  const record = await response.json();
  if (record.id !== id) throw new Error('O servidor retornou uma identidade de objetivo inesperada.');
  operation.current.result = record as ConcursoItem;
  return operation.current.result;
}
