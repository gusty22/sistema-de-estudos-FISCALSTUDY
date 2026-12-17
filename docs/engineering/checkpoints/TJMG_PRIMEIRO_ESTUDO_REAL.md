# Roteiro Operacional — Primeiro Estudo Real (TJMG Pré-Edital)

Este roteiro orienta o início do uso pessoal diário do FiscalStudy para preparação pré-edital direcionada ao **TJMG**, preservando o isolamento em relação às bases sintéticas de homologação e sem presumir edital oficial publicado.

---

## 1. Pré-requisitos e Segurança Operacional

1. **Separar ambiente pessoal de ambiente sintético:**
   - Após a integração e decisão GO do mantenedor, siga [Inicialização local — Fase 3](../LOCAL_RUNTIME.md). O launcher usa API `127.0.0.1:18080` e interface `127.0.0.1:15173`, com configuração pessoal separada e autorização explícita. O padrão do launcher é `synthetic`; não inicie uma sessão real durante a homologação.
   - Nunca aponte scripts de teste (`AUTOMATED_TEST`) ou diretórios `isolated-runs` para a base pessoal.
2. **Token administrativo (apenas em memória):**
   - Com o launcher conjunto, obtenha o token temporário do campo `token` em `runtime.json`, no diretório de artefatos do ambiente pessoal, e informe-o apenas na interface (`Importar Provas/PDFs` → `Token administrativo` → `🔑 Aplicar Token`). Esse arquivo local não deve ser versionado. Na inicialização manual de desenvolvimento, configure o token conforme o perfil utilizado; não combine instruções de portas e variáveis de launchers diferentes.
   - Nunca versione tokens no Git nem os exponha em variáveis `VITE_*`.
3. **Backup prévio:**
   - Antes da primeira carga real de edital ou questões, gere um backup físico íntegro (`Configurações` → `Dados & Backup` → informe o token administrativo local → `Carregar dados administrativos` → `📦 Criar Backup Consistente Agora`).

---

## 2. Cadastro Preliminar TJMG e Proveniência Histórica

1. Na tela inicial ou em `Meus Concursos / Metas` → `+ Novo Objetivo`:
   - Clique em **`⚖️ Preencher Pré-Edital TJMG (Histórico)`**.
   - Confirme que a situação permanece **`PREVISTO`** e a data como **`ESTIMADA`** (não presume edital publicado nem inventa datas, pesos ou vagas).
   - Mantenha a URL oficial de referência (`https://www.tjmg.jus.br/`) ou informe o link específico do edital histórico utilizado como base.
2. No **Passo 2 (Currículo)**:
   - Importe via **Importar JSON** a estrutura curricular obtida exclusivamente de fonte oficial/histórica conferida pelo estudante (formatos aceitos pelo `curriculumNormalizer`: JSON estruturado `{ "materias": [...] }`, formato nativo, mapa chave-valor ou lista tabular).
   - Revise os títulos e pesos pedagógicos (`1` = Básico, `2` = Intermediário, `3` = Alta Importância) na árvore curricular.
3. Nos **Passos 3 a 5**:
   - Declare a familiaridade inicial (`SELF_REPORTED`), ajuste a disponibilidade semanal real e conclua em **`Gerar meu planejamento`**.
   - A procedência será registrada como `PRE_EDITAL` (`JSON_STRUCTURALLY_VALID` ou `STRUCTURE_HUMAN_REVIEWED` quando revisada).

---

## 3. Carga de Questões e Classificação Curricular

1. Acesse **`Importar Provas/PDFs`**, informe o token administrativo local e clique em **`🔑 Aplicar Token`**.
2. Importe provas anteriores reais do TJMG (via PDF ou **`📦 Importar Lote JSON`** com metadados `banca`, `ano`, `orgao`, `cargo` e `gabaritoStatus` fiel à fonte).
3. Confira as questões no staging e clique em **`📥 Importar Aprovadas`** para publicar no banco operacional com backup físico automático.
4. Acesse **`Banco de Questões`** → **`Classificar questões por tópico`** e confirme o vínculo das questões aos tópicos do edital TJMG.

---

## 4. Rotina Diária de Estudo (`REAL_STUDY`)

1. **Iniciar do dia:** No `Dashboard` (`Início / Meu Plano`), clique em **`Começar Agora`** em *Sua Próxima Atividade* (1 clique) ou consulte `Planejamento Adaptativo`.
2. **Sessão de questões:** Resolva os blocos registrando confiança (`1` a `5`), fator de erro e justificativa/Feynman quando errar.
3. **Encerramento:** Encerre a sessão para registrar o resumo e atualizar a fila de revisões FSRS.
4. **Ajuste de disponibilidade:** Sempre que sua carga horária mudar, atualize em **`Rotina & Disponibilidade`** e clique em **`Salvar Padrão de Rotina`**.

---

## 5. Atualização Quando Houver Publicação Oficial do Edital TJMG

1. Não crie um concurso duplicado se quiser preservar o histórico acumulado nos tópicos equivalentes; utilize o endpoint/fluxo de atualização do edital do concurso existente (`POST /api/v1/concursos/{concursoId}/edital/import-json` com `tipo: "OFICIAL"`, `versao` atualizada e `linkEdital` oficial).
2. Caso opte por um novo objetivo específico para o edital oficial publicado, informe nome/cargo/ano distintos para evitar conflito `HTTP 409 (CONCURSO_ALREADY_EXISTS)` e vincule as questões ao novo escopo.
3. Confira manualmente os novos tópicos contra o documento oficial antes de marcar revisão humana.
