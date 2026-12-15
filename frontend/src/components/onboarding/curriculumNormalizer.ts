import type { CurriculumNode } from './AssistenteObjetivoWizard';

export interface CurriculumStats {
  disciplinesCount: number;
  topicsCount: number;
  subtopicsCount: number;
  totalNodes: number;
}

export type NormalizeResult =
  | { success: true; nodes: CurriculumNode[]; stats: CurriculumStats }
  | { success: false; error: string };

type NodeLevel = CurriculumNode['level'];

const VALID_LEVELS: ReadonlySet<string> = new Set([
  'DISCIPLINA',
  'UNIDADE',
  'TOPICO',
  'SUBTOPICO'
]);

/**
 * Remove blocos de formatação markdown (```json ... ```) caso o usuário
 * tenha colado a resposta do Gemini ou ChatGPT diretamente, inclusive com prosa ao redor.
 */
export function cleanJsonString(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch) {
    return fencedMatch[1].trim();
  }
  return trimmed;
}

function hashFnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Sanitiza o peso pedagógico para um inteiro válido no intervalo [1, 3].
 * Valores ausentes, NaN, Infinity, <= 0 ou não numéricos assumem padrão 2.
 */
function sanitizeWeight(raw: unknown): number {
  if (typeof raw === 'boolean' || raw === null || raw === undefined) {
    return 2;
  }
  const parsed =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim() !== ''
        ? Number(raw.trim())
        : Number.NaN;

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 2;
  }
  return Math.min(3, Math.max(1, Math.round(parsed)));
}

function extractTitle(item: unknown): string {
  if (typeof item === 'string') {
    return item.trim();
  }
  if (!item || typeof item !== 'object') {
    return '';
  }
  const obj = item as Record<string, unknown>;
  const raw =
    obj.title ??
    obj.nome ??
    obj.name ??
    obj.titulo ??
    obj.disciplina ??
    obj.materia ??
    obj.unidade ??
    obj.topico ??
    obj.subtopico ??
    obj.assunto ??
    obj.subassunto;
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
}

function extractOptionalText(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function isTabularRow(item: unknown): item is Record<string, unknown> {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  const hasDisc = 'disciplina' in obj || 'subject' in obj || 'materia' in obj;
  const hasTopic = 'topico' in obj || 'topic' in obj || 'assunto' in obj;
  const hasNested =
    Array.isArray(obj.topicos) ||
    Array.isArray(obj.topics) ||
    Array.isArray(obj.children) ||
    Array.isArray(obj.unidades);
  return hasDisc && hasTopic && !hasNested;
}

function groupTabularRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const discMap = new Map<
    string,
    {
      nome: string;
      unidades: Map<string, { nome: string; topicos: Map<string, Record<string, unknown>> }>;
      topicos: Map<string, Record<string, unknown>>;
    }
  >();

  for (const row of rows) {
    const discName = String(row.disciplina ?? row.subject ?? row.materia ?? '').trim();
    const topName = String(row.topico ?? row.topic ?? row.assunto ?? '').trim();
    if (!discName || !topName) continue;

    let discEntry = discMap.get(discName);
    if (!discEntry) {
      discEntry = { nome: discName, unidades: new Map(), topicos: new Map() };
      discMap.set(discName, discEntry);
    }

    const unitName = String(row.unidade ?? row.unit ?? '').trim();
    let targetTopics = discEntry.topicos;
    if (unitName) {
      let unitEntry = discEntry.unidades.get(unitName);
      if (!unitEntry) {
        unitEntry = { nome: unitName, topicos: new Map() };
        discEntry.unidades.set(unitName, unitEntry);
      }
      targetTopics = unitEntry.topicos;
    }

    let topicEntry = targetTopics.get(topName);
    if (!topicEntry) {
      topicEntry = {
        nome: topName,
        weight: row.weight ?? row.peso,
        description: row.description ?? row.descricao,
        sourceText: row.sourceText ?? row.fonte ?? row.referencia,
        subtopicos: [] as Record<string, unknown>[]
      };
      targetTopics.set(topName, topicEntry);
    } else {
      if (!topicEntry.description && (row.description || row.descricao)) {
        topicEntry.description = row.description ?? row.descricao;
      }
      if (!topicEntry.sourceText && (row.sourceText || row.fonte || row.referencia)) {
        topicEntry.sourceText = row.sourceText ?? row.fonte ?? row.referencia;
      }
    }

    const subName = String(row.subtopico ?? row.subtopic ?? row.subassunto ?? '').trim();
    if (subName) {
      (topicEntry.subtopicos as Record<string, unknown>[]).push({
        nome: subName,
        weight: row.weight ?? row.peso,
        description: row.description ?? row.descricao,
        sourceText: row.sourceText ?? row.fonte ?? row.referencia
      });
    }
  }

  return Array.from(discMap.values()).map((disc) => {
    const result: Record<string, unknown> = { nome: disc.nome };
    if (disc.unidades.size > 0) {
      result.unidades = Array.from(disc.unidades.values()).map((u) => ({
        nome: u.nome,
        topicos: Array.from(u.topicos.values())
      }));
    }
    if (disc.topicos.size > 0) {
      result.topicos = Array.from(disc.topicos.values());
    }
    return result;
  });
}

function normalizeArrayList(list: unknown[]): unknown[] {
  const tabular = list.filter(isTabularRow);
  if (tabular.length === 0) return list;
  const nonTabular = list.filter((item) => !isTabularRow(item));
  return [...groupTabularRows(tabular), ...nonTabular];
}

function extractRawList(data: unknown): unknown[] | null {
  if (Array.isArray(data)) {
    return normalizeArrayList(data);
  }

  if (typeof data !== 'object' || data === null) {
    return null;
  }

  const obj = data as Record<string, unknown>;

  // Caso especial: objeto representando uma única disciplina com seus tópicos/unidades
  const hasSingleDiscName =
    typeof obj.disciplina === 'string' ||
    typeof obj.materia === 'string' ||
    typeof obj.nome === 'string' ||
    typeof obj.title === 'string' ||
    typeof obj.name === 'string';
  const hasSingleDiscChildren =
    Array.isArray(obj.topicos) ||
    Array.isArray(obj.topics) ||
    Array.isArray(obj.unidades);

  if (hasSingleDiscName && hasSingleDiscChildren) {
    return [obj];
  }

  const candidateKeys = [
    'materias',
    'disciplinas',
    'subjects',
    'conteudo',
    'conteudos',
    'edital',
    'curriculum',
    'nodes',
    'items',
    'tree',
    'topicos',
    'topics'
  ];

  for (const key of candidateKeys) {
    if (Array.isArray(obj[key])) {
      return normalizeArrayList(obj[key] as unknown[]);
    }
  }

  // Mapa chave-valor: { "Disciplina": ["Tópico 1", ...] } (ignorando metadados escalares)
  const mapEntries = Object.entries(obj).filter(
    ([, val]) => Array.isArray(val) || (val !== null && typeof val === 'object')
  );
  if (mapEntries.length > 0) {
    return mapEntries.map(([key, val]) => ({
      nome: key,
      topicos: Array.isArray(val) ? val : [val]
    }));
  }

  return null;
}

function getChildBuckets(obj: Record<string, unknown>): { items: unknown[]; inferredLevel?: NodeLevel }[] {
  const buckets: { items: unknown[]; inferredLevel?: NodeLevel }[] = [];
  if (Array.isArray(obj.children) && obj.children.length > 0) {
    buckets.push({ items: obj.children });
  }
  if (Array.isArray(obj.unidades) && obj.unidades.length > 0) {
    buckets.push({ items: obj.unidades, inferredLevel: 'UNIDADE' });
  }
  const topicArrays = [obj.topicos, obj.topics, obj.conteudos];
  for (const arr of topicArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      buckets.push({ items: arr, inferredLevel: 'TOPICO' });
    }
  }
  const subArrays = [obj.subtopicos, obj.subtopics, obj.itens];
  for (const arr of subArrays) {
    if (Array.isArray(arr) && arr.length > 0) {
      buckets.push({ items: arr, inferredLevel: 'SUBTOPICO' });
    }
  }
  if (Array.isArray(obj.items) && obj.items.length > 0) {
    buckets.push({ items: obj.items });
  }
  return buckets;
}

/**
 * Normaliza qualquer estrutura de currículo para o formato canônico CurriculumNode[].
 * Suporta:
 * 1. Formato Gemini / LLM: { "materias": [ { "id": "...", "nome": "...", "topicos": [...] } ] }
 * 2. Formato nativo: CurriculumNode[]
 * 3. Lista linear de matérias ou strings: [ { "nome": "...", "topicos": [...] } ] ou ["Português"]
 * 4. Dicionário chave-valor: { "Disciplina": ["Tópico 1", "Tópico 2"] }
 * 5. Lista tabular / verticalizada: [ { "disciplina": "...", "topico": "..." } ]
 * 6. Objeto de disciplina única: { "disciplina": "...", "topicos": [...] }
 */
export function normalizeCurriculum(input: unknown): NormalizeResult {
  if (input === null || input === undefined) {
    return { success: false, error: 'Nenhum dado informado para importação.' };
  }

  let data = input;

  if (typeof input === 'string') {
    const cleaned = cleanJsonString(input);
    if (!cleaned) {
      return { success: false, error: 'O conteúdo JSON fornecido está vazio.' };
    }
    try {
      data = JSON.parse(cleaned);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'erro de sintaxe';
      return {
        success: false,
        error: `JSON inválido ou corrompido: ${msg}. Verifique se o texto copiado está completo.`
      };
    }
  }

  if (typeof data !== 'object' || data === null) {
    return {
      success: false,
      error: 'Estrutura JSON incompatível. Esperava-se um objeto ou lista contendo matérias e tópicos.'
    };
  }

  const rawMaterias = extractRawList(data);
  if (!rawMaterias || rawMaterias.length === 0) {
    return {
      success: false,
      error: 'Não foi possível encontrar a lista de matérias ou disciplinas no JSON. Certifique-se de incluir a chave "materias" ou uma lista de conteúdos.'
    };
  }

  const stats: CurriculumStats = {
    disciplinesCount: 0,
    topicsCount: 0,
    subtopicsCount: 0,
    totalNodes: 0
  };

  const usedIds = new Set<string>();

  function allocateUniqueId(preferredId: unknown, fallbackPath: string): string {
    const raw =
      typeof preferredId === 'string' || typeof preferredId === 'number'
        ? String(preferredId).trim()
        : '';
    const base = raw || `node_${hashFnv1a(fallbackPath)}`;
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let suffix = 2;
    while (usedIds.has(`${base}_${suffix}`)) {
      suffix++;
    }
    const unique = `${base}_${suffix}`;
    usedIds.add(unique);
    return unique;
  }

  function resolveLevel(
    explicitLevel: unknown,
    inferredLevel: NodeLevel | undefined,
    parentLevel: NodeLevel | undefined
  ): NodeLevel {
    if (typeof explicitLevel === 'string' && VALID_LEVELS.has(explicitLevel)) {
      return explicitLevel as NodeLevel;
    }
    if (inferredLevel) {
      return inferredLevel;
    }
    if (!parentLevel) return 'DISCIPLINA';
    if (parentLevel === 'DISCIPLINA' || parentLevel === 'UNIDADE') return 'TOPICO';
    return 'SUBTOPICO';
  }

  function normalizeNode(
    rawNode: unknown,
    parentId: string | undefined,
    parentLevel: NodeLevel | undefined,
    inferredLevel: NodeLevel | undefined,
    pathPrefix: string
  ): CurriculumNode | null {
    const title = extractTitle(rawNode);
    if (!title) return null;

    const obj =
      rawNode && typeof rawNode === 'object' && !Array.isArray(rawNode)
        ? (rawNode as Record<string, unknown>)
        : {};

    const level = resolveLevel(obj.level, inferredLevel, parentLevel);
    const nodePath = `${pathPrefix}/${level}:${title}`;
    const id = allocateUniqueId(obj.id, nodePath);

    if (level === 'DISCIPLINA') stats.disciplinesCount++;
    else if (level === 'TOPICO') stats.topicsCount++;
    else if (level === 'SUBTOPICO') stats.subtopicsCount++;
    stats.totalNodes++;

    const children: CurriculumNode[] = [];
    for (const bucket of getChildBuckets(obj)) {
      for (const childRaw of bucket.items) {
        const child = normalizeNode(childRaw, id, level, bucket.inferredLevel, nodePath);
        if (child) children.push(child);
      }
    }

    return {
      id,
      parentId,
      title,
      level,
      description: extractOptionalText(obj, ['description', 'descricao']),
      sourceText: extractOptionalText(obj, ['sourceText', 'fonte', 'trecho', 'referencia']),
      weight: sanitizeWeight(obj.weight ?? obj.peso),
      prerequisites: Array.isArray(obj.prerequisites) ? obj.prerequisites.map(String) : [],
      active: obj.active !== false,
      children: children.length > 0 ? children : undefined
    };
  }

  const normalizedNodes: CurriculumNode[] = [];
  for (const item of rawMaterias) {
    const node = normalizeNode(item, undefined, undefined, 'DISCIPLINA', 'root');
    if (node) normalizedNodes.push(node);
  }

  if (normalizedNodes.length === 0) {
    return {
      success: false,
      error: 'Nenhuma matéria válida foi identificada na estrutura informada.'
    };
  }

  return {
    success: true,
    nodes: normalizedNodes,
    stats
  };
}
