import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// Run the actual submit handler without rendering React or copying its network logic.
const source = readFileSync(new URL('../src/components/onboarding/AssistenteObjetivoWizard.tsx', import.meta.url), 'utf8');
const start = source.indexOf('const handleFinalizePlan = async () => {');
const handler = stripTypeScriptTypes(source.slice(start, source.indexOf('\n  };', start) + 6));
const helper = new URL('../src/utils/contestCreation.ts', import.meta.url);
const operation = existsSync(helper) ? await import(helper.href) : {};

test('real conflicts preserve the server detail and HTTP 409 without adopting another record', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, options = {}) => options.method === 'POST'
    ? Response.json({ message: 'Synthetic scope conflict detail' }, { status: 409 })
    : Response.json({ id: 'foreign', nome: 'Other' });
  try {
    await assert.rejects(operation.createOrRecoverContest({ nome: 'Synthetic' }, { current: null }, {}), /HTTP 409.*Synthetic scope conflict detail/);
  } finally { globalThis.fetch = originalFetch; }
});

test('independent creations with identical metadata keep distinct operation identities', async () => {
  const originalFetch = globalThis.fetch;
  const ids = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    ids.push(body.id);
    return Response.json(body);
  };
  try {
    const payload = { nome: 'Synthetic', orgao: 'Tribunal' };
    await operation.createOrRecoverContest(payload, { current: null }, { topics: ['A'] });
    await operation.createOrRecoverContest(payload, { current: null }, { topics: ['B'] });
    assert.notEqual(ids[0], ids[1]);
  } finally { globalThis.fetch = originalFetch; }
});

test('pending creation freezes metadata and curriculum rather than silently adopting edits', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  const intent = { current: null };
  globalThis.fetch = async () => { requests++; throw new TypeError('lost response'); };
  try {
    await assert.rejects(operation.createOrRecoverContest({ nome: 'A' }, intent, { topics: ['A'] }));
    await assert.rejects(operation.createOrRecoverContest({ nome: 'A' }, intent, { topics: ['B'] }), /pendente/);
    assert.equal(requests, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('wizard reconciles a lost creation response and backend 409 without duplicate contests', async () => {
  const originalFetch = globalThis.fetch;
  const records = new Map();
  let loseResponse = true;
  let created = null;
  let error = null;
  let completed = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (url === '/api/v1/concursos') {
      const body = JSON.parse(options.body);
      const id = body.id || 'server-generated-slug';
      if (records.has(id)) return new Response('{}', { status: 409 });
      records.set(id, { ...body, id });
      if (loseResponse) { loseResponse = false; throw new TypeError('Synthetic lost acknowledgment'); }
      return Response.json(records.get(id));
    }
    if (String(url).startsWith('/api/v1/concursos/') && !options.method) {
      const id = decodeURIComponent(String(url).split('/').at(-1));
      return records.has(id) ? Response.json(records.get(id)) : new Response('{}', { status: 404 });
    }
    return Response.json({ status: 'SUCCESS' });
  };
  const operationRef = { current: null };
  const submit = () => {
    const scope = {
      setIsSubmitting() {}, setSubmitError(value) { error = value; },
      objectiveForm: { nome: 'Synthetic goal', instituicao: 'Synthetic tribunal', cargo: 'Oficial', banca: '', descricao: '', dataAvaliacao: '', fonteOficial: '', dataTipo: 'ESTIMADA' },
      curriculumTree: [], curriculumStatus: 'ESTRUTURALMENTE_VALIDO', routineDays: [],
      totalTopicsCount: 0,
      createdConcursoCache: created, setCreatedConcursoCache(value) { created = value; },
      setCurrentStepIndex() {}, onClose() {}, onConcursoCreated: undefined,
      onObjectiveCreated() { completed++; }, creationOperationRef: operationRef,
      createOrRecoverContest: operation.createOrRecoverContest,
    };
    return new Function(...Object.keys(scope), handler + '; return handleFinalizePlan();')(...Object.values(scope));
  };
  try {
    await submit();
    assert.equal(completed, 0);
    await submit();
    assert.equal(error, null);
    assert.equal(completed, 1);
    assert.equal(records.size, 1);
  } finally { globalThis.fetch = originalFetch; }
});
