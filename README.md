# FiscalStudy

Estado atual, entregas verificadas e pendências: [checkpoint do projeto](docs/PROJECT_CHECKPOINT.md). Consulte esse índice antes de iniciar uma tarefa; descrições de módulos não substituem evidências de implementação e testes.

## Descrição do Produto
O FiscalStudy é um sistema pessoal adaptativo de preparação para concursos, baseado em captura de eventos de telemetria cognitiva. O objetivo é atuar como um "terceiro observador", analisando continuamente o desempenho, a fluência, e as tendências do estudante para definir a melhor estratégia de estudo diária (avançar, revisar ou aprofundar).

## Arquitetura
A arquitetura do FiscalStudy foi desenhada para garantir escalabilidade e rastreabilidade absoluta de dados:
- **Append-Only Event Store:** Histórico de interações (como `QUESTION_PRESENTED`, `ANSWER_SUBMITTED`, etc.) gravado em formato imutável. Eventos nunca são editados ou apagados. As projeções materializadas (Analytics) leem este log para inferir estado.
- **Backend (Java / Spring Boot):** Implementação baseada em Arquitetura Hexagonal, com divisão clara de domínios (estudos, questões, ingestão, histórico).
- **Banco de Dados (SQLite):** Armazenamento relacional de rápida configuração, focado na utilização local, suportando logs de eventos e projeções materializadas.
- **Frontend (React / Vite):** Interface web responsiva para desktop e tablet com excelente usabilidade.
- **Ingestão (Python):** Processamento e *Boundary Stitching* de PDFs utilizando PyMuPDF para segmentar provas e gabaritos, separando conteúdo estruturado (questões, alternativas) e recortes visuais (Media Assets).

## Instruções de Uso

Inicialização conjunta com JDK 17/Python selecionados, diretórios externos ao código, preflight e encerramento seguro: [roteiro local da Fase 3](docs/engineering/LOCAL_RUNTIME.md). Comece com `./scripts/start-local.ps1 doctor`; o padrão é synthetic. O roteiro também descreve integração humana e preparação pessoal separada.

### Pré-requisitos
- JDK 17 (o `pom.xml` compila para Java 17; conferir `JAVA_HOME`, não apenas `java` no PATH)
- Node.js 20.19+ na linha 20, ou 22.12+ (requisito do Vite/plugin React/oxlint no lockfile)
- Python 3.12+
- Maven (ou wrapper `backend/mvnw.cmd`; o launcher offline exige Maven e dependências já em cache)
- R/Rscript e bibliotecas indicadas em `analytics-engine/` para as integrações analíticas; SQLite é fornecido pelo driver JDBC/Python, sem exigir CLI separado

### Homologação isolada (PowerShell, na raiz do repositório)

Use somente dados sintéticos. O perfil `isolated` fixa origem `AUTOMATED_TEST`, bind em loopback, Anki desligado e bases em um novo diretório `target/isolated-runs/` a cada execução. Não utiliza `db/`, reservado ao ambiente pessoal. Mantenha a janela aberta:

```powershell
node scripts/validate-backend.cjs -version
./scripts/start-isolated.ps1 -Port 18080 -FrontendPort 15173
```

O launcher é offline e não instala ferramentas. Se faltarem dependências, use o Maven existente com JDK 17 para `mvn -f backend/pom.xml test-compile` antes de repetir. Falhas de escrita em OneDrive/permissões precisam ser resolvidas no ambiente; não redirecione a homologação para a base pessoal.

### Subindo o Frontend (Aplicação Web)
Em outra janela, na raiz:

```powershell
npm --prefix frontend ci --ignore-scripts
node scripts/start-isolated-frontend.mjs 18080 15173
```

Acesse `http://127.0.0.1:15173`. Esse launcher aplica o proxy `/api` para `127.0.0.1:18080` somente nessa instância e recusa porta de interface ocupada. O backend isolado permite as origens loopback da porta `-FrontendPort`; ao mudar portas, passe os mesmos números nos dois comandos. O `npm run dev` convencional continua apontando para 8080; não o use para homologar um backend isolado em 18080.

### Verificação

```powershell
node scripts/validate-backend.cjs test-compile test
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run lint
node --test scripts/test_isolated_frontend.mjs
```

Os testes backend usam configurações sintéticas próprias, separadas de `db/` e das execuções isoladas. Resultado de fixture não demonstra aprendizagem pessoal. O uso `REAL_STUDY` permanece condicionado ao gate da [Issue #103](https://github.com/gusty22/sistema-de-estudos-FISCALSTUDY/issues/103) e à confirmação do mantenedor; não inicialize a configuração pessoal durante esta homologação.

Se o checkout recusar saídas de subprocessos, `python scripts/validate-backend-temporary.py` executa a suíte com artefatos descartáveis mantendo os fontes no lugar. Use o `ARTIFACT_ROOT` impresso em `python scripts/homologate-isolated-http.py '<ARTIFACT_ROOT>' --pdf` para o fluxo HTTP sintético completo (esse Python deve ter PyMuPDF). `python scripts/validate-r-temporary.py` permite validar R com saídas descartáveis. Configure `FISCALSTUDY_RSCRIPT`/`FISCALSTUDY_R_LIBS` conforme a instalação existente. Não substitua essa homologação pela configuração pessoal. Evidências, limitações e comandos: [relatório da Frente A](docs/engineering/checkpoints/MVP_FRENTE_A_2026-12-15.md).
