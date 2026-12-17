export interface ParsedBatchQuestion {
  index: number;
  numeroOriginal: number;
  statement: string;
  options: string[];
  correctOption: string;
  gabaritoStatus: 'DEFINITIVO' | 'PRELIMINAR' | 'PENDENTE' | 'ANULADA';
  disciplina: string;
  assunto: string;
  subassunto: string;
  justificativa: string;
  banca?: string;
  ano?: string;
  orgao?: string;
  cargo?: string;
  valid: boolean;
  errors: string[];
  isDuplicate: boolean;
  unclassified: boolean;
  unconfirmedGabarito: boolean;
}

export interface BatchImportMetadata {
  banca?: string;
  ano?: string;
  orgao?: string;
  cargo?: string;
  filename?: string;
}

export interface BatchImportStats {
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
  unclassified: number;
  unconfirmedGabarito: number;
}

export type ParseQuestionBatchResult =
  | {
      success: true;
      metadata: BatchImportMetadata;
      items: ParsedBatchQuestion[];
      stats: BatchImportStats;
    }
  | { success: false; error: string };

const VALID_GABARITO_STATUS = new Set(['DEFINITIVO', 'PRELIMINAR', 'PENDENTE', 'ANULADA']);

function cleanJsonBlock(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  const match = trimmed.match(/```(?:json)?\s*([\s\S]*)\s*```/i);
  return match ? match[1].trim() : trimmed;
}

function normalizeStatementKey(statement: string): string {
  return statement
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
      .filter((item) => item.length > 0);
  }
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .map(([k, v]) => `${k.trim().toUpperCase()}) ${String(v ?? '').trim()}`)
      .filter((item) => item.length > 3);
  }
  return [];
}

function extractCorrectOption(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const cleaned = String(raw).trim().toUpperCase();
  if (!cleaned) return '';
  const letterMatch = cleaned.match(/^([A-E])(?:\)|\.|\s|$)/);
  return letterMatch ? letterMatch[1] : '';
}

export function parseQuestionBatchJson(
  input: unknown,
  existingStatements: string[] = []
): ParseQuestionBatchResult {
  if (input === null || input === undefined) {
    return { success: false, error: 'Nenhum conteúdo JSON informado.' };
  }

  let data: unknown = input;
  if (typeof input === 'string') {
    const cleaned = cleanJsonBlock(input);
    if (!cleaned) {
      return { success: false, error: 'O JSON de questões está vazio.' };
    }
    try {
      data = JSON.parse(cleaned);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'erro de sintaxe';
      return { success: false, error: `JSON inválido: ${msg}` };
    }
  }

  let rawList: unknown[] | null = null;
  const metadata: BatchImportMetadata = {};

  if (Array.isArray(data)) {
    rawList = data;
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (obj.metadata && typeof obj.metadata === 'object' && !Array.isArray(obj.metadata)) {
      const meta = obj.metadata as Record<string, unknown>;
      if (meta.banca) metadata.banca = String(meta.banca).trim();
      if (meta.ano) metadata.ano = String(meta.ano).trim();
      if (meta.orgao) metadata.orgao = String(meta.orgao).trim();
      if (meta.cargo) metadata.cargo = String(meta.cargo).trim();
      if (meta.filename || meta.prova) metadata.filename = String(meta.filename ?? meta.prova).trim();
    }
    const candidate = obj.questions ?? obj.questoes ?? obj.items;
    if (Array.isArray(candidate)) {
      rawList = candidate;
    }
  }

  if (!rawList || rawList.length === 0) {
    return {
      success: false,
      error: 'Nenhuma questão encontrada. Envie uma lista [...] ou objeto com chave "questions".'
    };
  }

  const seenStatements = new Set<string>(
    existingStatements.map(normalizeStatementKey).filter((s) => s.length > 0)
  );

  const items: ParsedBatchQuestion[] = [];
  const stats: BatchImportStats = {
    total: rawList.length,
    valid: 0,
    invalid: 0,
    duplicates: 0,
    unclassified: 0,
    unconfirmedGabarito: 0
  };

  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i];
    const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

    const numeroRaw = Number(obj.numeroOriginal ?? obj.numero ?? i + 1);
    const numeroOriginal = Number.isFinite(numeroRaw) && numeroRaw > 0 ? Math.round(numeroRaw) : i + 1;
    const statement = String(obj.statement ?? obj.enunciado ?? obj.texto ?? '').trim();
    const options = normalizeOptions(obj.options ?? obj.alternativas);
    const correctOption = extractCorrectOption(obj.correctOption ?? obj.gabarito ?? obj.resposta);

    const rawStatus = String(obj.gabaritoStatus ?? obj.statusGabarito ?? '').trim().toUpperCase();
    let gabaritoStatus: ParsedBatchQuestion['gabaritoStatus'] = VALID_GABARITO_STATUS.has(rawStatus)
      ? (rawStatus as ParsedBatchQuestion['gabaritoStatus'])
      : correctOption
        ? 'PRELIMINAR'
        : 'PENDENTE';

    if (!correctOption && gabaritoStatus !== 'ANULADA') {
      gabaritoStatus = 'PENDENTE';
    }

    const disciplina = String(obj.disciplina ?? obj.subject ?? obj.materia ?? '').trim();
    const assunto = String(obj.assunto ?? obj.topico ?? obj.topic ?? '').trim();
    const subassunto = String(obj.subassunto ?? obj.subtopico ?? '').trim();
    const justificativa = String(obj.justificativa ?? obj.explicacao ?? obj.comentario ?? '').trim();

    const errors: string[] = [];
    if (!statement) {
      errors.push('Enunciado ausente');
    }
    if (options.length < 2) {
      errors.push('Mínimo de 2 alternativas');
    }

    const stmtKey = statement ? normalizeStatementKey(statement) : '';
    const isDuplicate = Boolean(stmtKey && seenStatements.has(stmtKey));
    if (stmtKey && !isDuplicate) {
      seenStatements.add(stmtKey);
    }

    const unclassified = !disciplina || !assunto;
    const unconfirmedGabarito = gabaritoStatus !== 'DEFINITIVO' && gabaritoStatus !== 'ANULADA';
    const valid = errors.length === 0;

    if (valid) stats.valid++;
    else stats.invalid++;
    if (isDuplicate) stats.duplicates++;
    if (unclassified) stats.unclassified++;
    if (unconfirmedGabarito) stats.unconfirmedGabarito++;

    items.push({
      index: i,
      numeroOriginal,
      statement,
      options,
      correctOption,
      gabaritoStatus,
      disciplina,
      assunto,
      subassunto,
      justificativa,
      banca: obj.banca ? String(obj.banca).trim() : metadata.banca,
      ano: obj.ano ? String(obj.ano).trim() : metadata.ano,
      orgao: obj.orgao ? String(obj.orgao).trim() : metadata.orgao,
      cargo: obj.cargo ? String(obj.cargo).trim() : metadata.cargo,
      valid,
      errors,
      isDuplicate,
      unclassified,
      unconfirmedGabarito
    });
  }

  return {
    success: true,
    metadata,
    items,
    stats
  };
}
