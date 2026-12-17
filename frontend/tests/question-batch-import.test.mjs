import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestionBatchJson } from '../src/utils/questionBatchImport.ts';

test('questionBatchImport: valida lote JSON com metadados, alternativas em objeto/array e gabarito', () => {
  const payload = `Aqui estão as questões:
\`\`\`json
{
  "metadata": { "banca": "IBFC", "ano": "2022", "orgao": "TJMG", "cargo": "Técnico Judiciário" },
  "questions": [
    {
      "numeroOriginal": 1,
      "disciplina": "Língua Portuguesa",
      "assunto": "Interpretação de Textos",
      "statement": "Assinale a alternativa correta sobre coesão.",
      "options": ["A) Opção A", "B) Opção B", "C) Opção C", "D) Opção D"],
      "correctOption": "A",
      "gabaritoStatus": "DEFINITIVO"
    },
    {
      "numeroOriginal": 2,
      "disciplina": "Noções de Direito",
      "assunto": "Direitos Fundamentais",
      "statement": "Sobre o art. 5º da CF/88, assinale a correta.",
      "options": { "A": "Item 1", "B": "Item 2" },
      "correctOption": "B"
    }
  ]
}
\`\`\``;

  const res = parseQuestionBatchJson(payload);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.metadata.banca, 'IBFC');
  assert.equal(res.metadata.orgao, 'TJMG');
  assert.equal(res.stats.total, 2);
  assert.equal(res.stats.valid, 2);
  assert.equal(res.stats.duplicates, 0);
  assert.equal(res.stats.unclassified, 0);
  assert.equal(res.stats.unconfirmedGabarito, 1);
  assert.equal(res.items[0].unconfirmedGabarito, false);
  assert.equal(res.items[1].gabaritoStatus, 'PRELIMINAR');
  assert.equal(res.items[1].options[0], 'A) Item 1');
});

test('questionBatchImport: detecta duplicidades internas e contra acervo existente', () => {
  const existing = ['Qual a capital de Minas Gerais?'];
  const batch = [
    {
      statement: '  qual a   capital de minas gerais? ',
      options: ['A) BH', 'B) SP'],
      correctOption: 'A'
    },
    {
      statement: 'Nova questão sobre atos administrativos.',
      options: ['A) Sim', 'B) Não']
    },
    {
      statement: 'Nova questão sobre atos administrativos.',
      options: ['A) Sim', 'B) Não']
    }
  ];

  const res = parseQuestionBatchJson(batch, existing);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.duplicates, 2);
  assert.equal(res.items[0].isDuplicate, true);
  assert.equal(res.items[1].isDuplicate, false);
  assert.equal(res.items[2].isDuplicate, true);
  assert.equal(res.items[1].unclassified, true);
  assert.equal(res.items[1].gabaritoStatus, 'PENDENTE');
  assert.equal(res.items[1].unconfirmedGabarito, true);
});

test('questionBatchImport: rejeita lote vazio ou item sem enunciado/alternativas', () => {
  assert.equal(parseQuestionBatchJson('').success, false);
  assert.equal(parseQuestionBatchJson({ questions: [] }).success, false);

  const res = parseQuestionBatchJson([
    { statement: '', options: ['A) 1'] }
  ]);
  assert.equal(res.success, true);
  if (!res.success) return;

  assert.equal(res.stats.valid, 0);
  assert.equal(res.stats.invalid, 1);
  assert.equal(res.items[0].valid, false);
  assert.equal(res.items[0].errors.length, 2);
});
