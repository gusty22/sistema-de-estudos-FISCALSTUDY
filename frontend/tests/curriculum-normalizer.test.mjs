import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCurriculum, cleanJsonString } from '../src/components/onboarding/curriculumNormalizer.ts';

test('curriculumNormalizer: cleanJsonString remove cercas markdown', () => {
  const withFence = '```json\n{"materias": []}\n```';
  assert.equal(cleanJsonString(withFence), '{"materias": []}');

  const withFenceNoLang = '```\n{"materias": []}\n```';
  assert.equal(cleanJsonString(withFenceNoLang), '{"materias": []}');

  const plain = '{"materias": []}';
  assert.equal(cleanJsonString(plain), '{"materias": []}');
});

test('curriculumNormalizer: normaliza com sucesso o JSON estruturado do Gemini fornecido pelo usuario', () => {
  const userJson = {
    materias: [
      {
        id: 'mat_001',
        nome: 'Língua Portuguesa (Português)',
        topicos: [
          { id: 'top_001', nome: 'Compreensão e interpretação de textos', subtopicos: [] },
          { id: 'top_002', nome: 'Gêneros e tipos de textos', subtopicos: [] },
          {
            id: 'top_003',
            nome: 'Variação linguística',
            subtopicos: [{ id: 'sub_001', nome: 'Diversidade de usos da língua' }]
          }
        ]
      },
      {
        id: 'mat_002',
        nome: 'Raciocínio Lógico',
        topicos: [
          {
            id: 'top_019',
            nome: 'Noções básicas da lógica matemática',
            subtopicos: [
              { id: 'sub_015', nome: 'Proposições' },
              { id: 'sub_016', nome: 'Conectivos' }
            ]
          }
        ]
      }
    ]
  };

  const res = normalizeCurriculum(userJson);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.disciplinesCount, 2);
  assert.equal(res.stats.topicsCount, 4);
  assert.equal(res.stats.subtopicsCount, 3);
  assert.equal(res.nodes.length, 2);

  const mat1 = res.nodes[0];
  assert.equal(mat1.id, 'mat_001');
  assert.equal(mat1.title, 'Língua Portuguesa (Português)');
  assert.equal(mat1.level, 'DISCIPLINA');
  assert.equal(mat1.children?.length, 3);

  const top3 = mat1.children?.[2];
  assert.equal(top3?.id, 'top_003');
  assert.equal(top3?.title, 'Variação linguística');
  assert.equal(top3?.level, 'TOPICO');
  assert.equal(top3?.parentId, 'mat_001');
  assert.equal(top3?.children?.length, 1);

  const sub1 = top3?.children?.[0];
  assert.equal(sub1?.id, 'sub_001');
  assert.equal(sub1?.title, 'Diversidade de usos da língua');
  assert.equal(sub1?.level, 'SUBTOPICO');
  assert.equal(sub1?.parentId, 'top_003');
});

test('curriculumNormalizer: aceita string JSON diretamente com cercas markdown', () => {
  const jsonStr = `\`\`\`json
{
  "materias": [
    {
      "nome": "Direito Constitucional",
      "topicos": [
        { "nome": "Direitos Fundamentais" }
      ]
    }
  ]
}
\`\`\``;

  const res = normalizeCurriculum(jsonStr);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.disciplinesCount, 1);
  assert.equal(res.stats.topicsCount, 1);
  assert.equal(res.nodes[0].title, 'Direito Constitucional');
  assert.equal(res.nodes[0].children?.[0].title, 'Direitos Fundamentais');
});

test('curriculumNormalizer: preserva e sanitiza formato nativo CurriculumNode[]', () => {
  const nativeNodes = [
    {
      id: 'node_d1',
      title: 'Direito Tributário',
      level: 'DISCIPLINA',
      weight: 3,
      prerequisites: [],
      active: true,
      children: [
        {
          id: 'node_t1',
          parentId: 'node_d1',
          title: 'Sistema Tributário Nacional',
          level: 'TOPICO',
          weight: 3,
          prerequisites: [],
          active: true
        }
      ]
    }
  ];

  const res = normalizeCurriculum(nativeNodes);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.disciplinesCount, 1);
  assert.equal(res.stats.topicsCount, 1);
  assert.equal(res.nodes[0].title, 'Direito Tributário');
  assert.equal(res.nodes[0].children?.[0].title, 'Sistema Tributário Nacional');
});

test('curriculumNormalizer: normaliza as 10 materias completas do Gemini', () => {
  const fullJson = {
    materias: [
      { id: "mat_001", nome: "Língua Portuguesa (Português)", topicos: [{ id: "top_001", nome: "Interpretação", subtopicos: [] }] },
      { id: "mat_002", nome: "Raciocínio Lógico", topicos: [{ id: "top_019", nome: "Lógica", subtopicos: [] }] },
      { id: "mat_003", nome: "Matemática", topicos: [{ id: "top_023", nome: "Conjuntos", subtopicos: [] }] },
      { id: "mat_004", nome: "Informática", topicos: [{ id: "top_031", nome: "Backup", subtopicos: [] }] },
      { id: "mat_005", nome: "Atualidades e Conhecimentos Gerais", topicos: [{ id: "top_042", nome: "Cultura", subtopicos: [] }] },
      { id: "mat_006", nome: "Direito Constitucional (CF/1988 e Doutrina)", topicos: [{ id: "top_049", nome: "CF", subtopicos: [] }] },
      { id: "mat_007", nome: "Direito Administrativo (Doutrina e Leis Federais)", topicos: [{ id: "top_050", nome: "Poderes", subtopicos: [] }] },
      { id: "mat_008", nome: "Direito Administrativo Municipal", topicos: [{ id: "top_053", nome: "Lei Orgânica", subtopicos: [] }] },
      { id: "mat_009", nome: "Auditoria Privada", topicos: [{ id: "top_058", nome: "Aspectos", subtopicos: [] }] },
      { id: "mat_010", nome: "Estatística", topicos: [{ id: "top_073", nome: "Amostragem", subtopicos: [] }] }
    ]
  };

  const res = normalizeCurriculum(fullJson);
  assert.equal(res.success, true);
  if (!res.success) return;
  assert.equal(res.stats.disciplinesCount, 10);
  assert.equal(res.nodes.length, 10);
  assert.equal(res.nodes[0].title, "Língua Portuguesa (Português)");
  assert.equal(res.nodes[9].title, "Estatística");
});

test('curriculumNormalizer: retorna erro amigável para JSON inválido ou vazio', () => {
  assert.equal(normalizeCurriculum(null).success, false);
  assert.equal(normalizeCurriculum('').success, false);
  assert.equal(normalizeCurriculum('{ invalid json').success, false);
  assert.equal(normalizeCurriculum({}).success, false);
});

test('curriculumNormalizer: gera IDs determinísticos e idempotentes em importações repetidas (sem Math.random)', () => {
  const nativeWithoutIds = [
    {
      title: 'Direito Civil',
      level: 'DISCIPLINA',
      children: [
        { title: 'Obrigações', level: 'TOPICO', children: [{ title: 'Mora', level: 'SUBTOPICO' }] }
      ]
    }
  ];

  const first = normalizeCurriculum(nativeWithoutIds);
  const second = normalizeCurriculum(nativeWithoutIds);
  assert.equal(first.success, true);
  assert.equal(second.success, true);
  if (!first.success || !second.success) return;

  assert.deepEqual(first.nodes, second.nodes);
  assert.ok(first.nodes[0].id.length > 0);
  assert.equal(first.nodes[0].children?.[0].parentId, first.nodes[0].id);
  assert.equal(first.nodes[0].children?.[0].children?.[0].parentId, first.nodes[0].children?.[0].id);
});

test('curriculumNormalizer: desambigua IDs duplicados preservando parentId consistente', () => {
  const collectIds = (nodes, acc = []) => {
    for (const n of nodes) {
      acc.push(n.id);
      if (n.children) collectIds(n.children, acc);
    }
    return acc;
  };

  const nativeWithDups = [
    {
      id: 'dup_1',
      title: 'Português',
      level: 'DISCIPLINA',
      children: [
        { id: 'dup_1', title: 'Crase', level: 'TOPICO' },
        { id: 'dup_1', title: 'Regência', level: 'TOPICO' }
      ]
    },
    {
      id: 'dup_1',
      title: 'Matemática',
      level: 'DISCIPLINA'
    }
  ];

  const res = normalizeCurriculum(nativeWithDups);
  assert.equal(res.success, true);
  if (!res.success) return;

  const ids = collectIds(res.nodes);
  assert.equal(new Set(ids).size, ids.length, `IDs duplicados encontrados: ${ids.join(', ')}`);
  assert.equal(res.nodes[0].children?.[0].parentId, res.nodes[0].id);
  assert.equal(res.nodes[0].children?.[1].parentId, res.nodes[0].id);

  const hierarchicalWithDups = {
    materias: [
      {
        id: 'same',
        nome: 'Direito Constitucional',
        topicos: [
          { id: 'same', nome: 'Princípios' },
          { id: 'same', nome: 'Direitos Fundamentais' }
        ]
      }
    ]
  };

  const resHier = normalizeCurriculum(hierarchicalWithDups);
  assert.equal(resHier.success, true);
  if (!resHier.success) return;
  const hierIds = collectIds(resHier.nodes);
  assert.equal(new Set(hierIds).size, hierIds.length);
  assert.equal(resHier.nodes[0].children?.[0].parentId, resHier.nodes[0].id);
});

test('curriculumNormalizer: valida e sanitiza pesos inválidos (NaN, Infinity, <=0, >3, strings)', () => {
  const input = [
    {
      id: 'd1',
      title: 'Disciplina A',
      level: 'DISCIPLINA',
      weight: Number.NaN,
      children: [
        { id: 't1', title: 'T1', level: 'TOPICO', weight: -5 },
        { id: 't2', title: 'T2', level: 'TOPICO', weight: 0 },
        { id: 't3', title: 'T3', level: 'TOPICO', weight: Number.POSITIVE_INFINITY },
        { id: 't4', title: 'T4', level: 'TOPICO', weight: 99 },
        { id: 't5', title: 'T5', level: 'TOPICO', weight: '3' },
        { id: 't6', title: 'T6', level: 'TOPICO', weight: 'invalido' }
      ]
    }
  ];

  const res = normalizeCurriculum(input);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.nodes[0].weight, 2);
  const weights = res.nodes[0].children?.map((c) => c.weight);
  assert.deepEqual(weights, [2, 2, 2, 3, 3, 2]);
});

test('curriculumNormalizer: suporta formato tabular/verticalizado sem perda silenciosa de tópicos', () => {
  const tabular = [
    { disciplina: 'Língua Portuguesa', topico: 'Crase', subtopico: 'Casos proibidos', peso: 3 },
    { disciplina: 'Língua Portuguesa', topico: 'Sintaxe', peso: 2 },
    { disciplina: 'Direito Constitucional', topico: 'Direitos Fundamentais', peso: 3 }
  ];

  const res = normalizeCurriculum(tabular);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.disciplinesCount, 2);
  assert.equal(res.stats.topicsCount, 3);
  assert.equal(res.stats.subtopicsCount, 1);
  assert.equal(res.nodes[0].title, 'Língua Portuguesa');
  assert.equal(res.nodes[0].children?.length, 2);
  assert.equal(res.nodes[0].children?.[0].title, 'Crase');
  assert.equal(res.nodes[0].children?.[0].children?.[0].title, 'Casos proibidos');
  assert.equal(res.nodes[0].children?.[0].weight, 3);
});

test('curriculumNormalizer: suporta variações de LLMs (texto ao redor de cercas, disciplina única, mapa e lista de strings)', () => {
  const llmWithProse = `Aqui está o edital estruturado:
\`\`\`json
{
  "materias": [
    {
      "nome": "Direito Penal",
      "descricao": "Parte Geral",
      "fonte": "Edital TJMG 2022",
      "topicos": [{ "nome": "Teoria do Crime" }]
    }
  ]
}
\`\`\`
Bons estudos!`;

  const resProse = normalizeCurriculum(llmWithProse);
  assert.equal(resProse.success, true);
  if (resProse.success) {
    assert.equal(resProse.nodes[0].title, 'Direito Penal');
    assert.equal(resProse.nodes[0].description, 'Parte Geral');
    assert.equal(resProse.nodes[0].sourceText, 'Edital TJMG 2022');
  }

  const singleDisciplineObj = {
    disciplina: 'Língua Portuguesa',
    topicos: ['Interpretação de Texto', 'Coesão e Coerência']
  };
  const resSingle = normalizeCurriculum(singleDisciplineObj);
  assert.equal(resSingle.success, true);
  if (resSingle.success) {
    assert.equal(resSingle.stats.disciplinesCount, 1);
    assert.equal(resSingle.stats.topicsCount, 2);
    assert.equal(resSingle.nodes[0].title, 'Língua Portuguesa');
  }

  const stringList = ['Português', 'Raciocínio Lógico'];
  const resStrings = normalizeCurriculum(stringList);
  assert.equal(resStrings.success, true);
  if (resStrings.success) {
    assert.equal(resStrings.stats.disciplinesCount, 2);
    assert.equal(resStrings.nodes[0].title, 'Português');
  }
});

test('curriculumNormalizer: preserva hierarquia de 4 níveis (DISCIPLINA -> UNIDADE -> TOPICO -> SUBTOPICO) sem perda', () => {
  const fourLevels = {
    materias: [
      {
        nome: 'Direito Administrativo',
        unidades: [
          {
            nome: 'Atos Administrativos',
            topicos: [
              {
                nome: 'Requisitos',
                subtopicos: [{ nome: 'Competência e Finalidade' }]
              }
            ]
          }
        ]
      }
    ]
  };

  const res = normalizeCurriculum(fourLevels);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.disciplinesCount, 1);
  assert.equal(res.stats.topicsCount, 1);
  assert.equal(res.stats.subtopicsCount, 1);
  assert.equal(res.stats.totalNodes, 4);
  const unidade = res.nodes[0].children?.[0];
  assert.equal(unidade?.level, 'UNIDADE');
  assert.equal(unidade?.title, 'Atos Administrativos');
  assert.equal(unidade?.children?.[0].level, 'TOPICO');
  assert.equal(unidade?.children?.[0].children?.[0].level, 'SUBTOPICO');
});

test('curriculumNormalizer: preserva JSON com cercas markdown internas, wrapper { nome, conteudos } e arrays mistos', () => {
  const jsonWithInnerFence = JSON.stringify({
    materias: [
      {
        nome: 'Informática',
        descricao: 'Exemplo:\n```sql\nSELECT 1;\n```',
        topicos: [{ nome: 'Banco de Dados' }]
      }
    ]
  });
  const resFence = normalizeCurriculum(jsonWithInnerFence);
  assert.equal(resFence.success, true);
  if (resFence.success) {
    assert.equal(resFence.nodes[0].title, 'Informática');
    assert.ok(resFence.nodes[0].description?.includes('SELECT 1;'));
  }

  const outerAndInnerFence = `Aqui está:\n\`\`\`json\n${jsonWithInnerFence}\n\`\`\`\nFim.`;
  const resOuterInner = normalizeCurriculum(outerAndInnerFence);
  assert.equal(resOuterInner.success, true);
  if (resOuterInner.success) {
    assert.equal(resOuterInner.nodes[0].title, 'Informática');
    assert.ok(resOuterInner.nodes[0].description?.includes('SELECT 1;'));
  }

  const wrapperConteudos = {
    nome: 'Edital TJMG',
    conteudos: [
      { nome: 'Português', topicos: [{ nome: 'Crase' }] },
      { nome: 'Direito', topicos: [{ nome: 'Atos' }] }
    ]
  };
  const resWrapper = normalizeCurriculum(wrapperConteudos);
  assert.equal(resWrapper.success, true);
  if (resWrapper.success) {
    assert.equal(resWrapper.stats.disciplinesCount, 2);
    assert.equal(resWrapper.nodes[0].title, 'Português');
  }

  const mixedArray = [
    { disciplina: 'Português', topico: 'Crase' },
    { nome: 'Matemática', topicos: [{ nome: 'Razão e Proporção' }] }
  ];
  const resMixed = normalizeCurriculum(mixedArray);
  assert.equal(resMixed.success, true);
  if (resMixed.success) {
    assert.equal(resMixed.stats.disciplinesCount, 2);
    assert.equal(resMixed.stats.topicsCount, 2);
  }
});
