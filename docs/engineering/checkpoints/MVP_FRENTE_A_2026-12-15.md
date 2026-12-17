# MVP operacional — Frente A — 15/12/2026

Issue [#104](https://github.com/gusty22/sistema-de-estudos-FISCALSTUDY/issues/104), filha de [#103](https://github.com/gusty22/sistema-de-estudos-FISCALSTUDY/issues/103). Entrega na [PR draft #109](https://github.com/gusty22/sistema-de-estudos-FISCALSTUDY/pull/109), branch `fix/mvp-frente-a-integrity-20261215`, base confirmada `bc2908c2122a7fba953a270f7b7a135bbd4675ed`. O HEAD final deve ser consultado na PR; nenhum merge, force-push ou push na main foi executado.

**Resultado de engenharia:** 459 testes backend aprovados, zero falhas/erros/skips; fluxo HTTP real com PDF sintético, classificação, tentativa errada, anotação, retry, conflito, backup/restauração e reinício aprovado. Isto não libera o uso pessoal: inicialização convencional no OneDrive, integração visual da Frente B e revisão/CI continuam sendo gates separados.

## Recuperação e preservação

Foram lidos `AGENTS.md`, `.agents/memory/CONTEXT.md`, workflow de PRs, Issues e PRs atuais; executados `context.py doctor` e `task list`. A main foi buscada novamente antes da publicação. Os snapshots de outubro são históricos.

O diretório recebido contém vários checkouts. Alterações prévias, inclusive exclusões em outro checkout e arquivos modificados em `fiscalstudy-dev-environment`, foram preservadas. Este trabalho usou o checkout inicialmente limpo `fiscalstudy-poc06-codex`, em branch exclusiva. Nenhum banco pessoal foi aberto, copiado ou modificado. Nenhum componente frontend de produto atribuído ao Antigravity foi editado.

## Ambiente observado

| Componente | Resultado | Evidência |
|---|---|---|
| Java | PASS | Launcher Maven usa JDK 17.0.12. O `java` genérico no PATH retorna Java 8 e não serve para o projeto. |
| Maven | PASS | 3.9.16 existente. Faltava Spring Boot 3.3.4 no cache; dependências declaradas foram obtidas do Maven Central. Nenhum runtime foi instalado. |
| Node | PASS | 24.11.0; lockfile exige `^20.19.0 || >=22.12.0` para Vite/plugin React/oxlint. |
| Python | PASS | Runtime Codex 3.12.14 sem PyMuPDF; Python 3.13.7 já instalado contém PyMuPDF e passou os testes de ingestão. O backend agora respeita `FISCALSTUDY_PYTHON`. |
| R | PASS | R 4.5.1 existente; 1151 verificações aprovadas com bibliotecas explicitamente configuradas, sem instalação. |
| SQLite | PASS | Python reportou 3.53.1; driver JDBC do POM 3.53.4.0. CLI separado não é necessário. |
| Escrita no checkout | BLOCKED ambiental | Subprocessos não conseguem criar/gravar arquivos nesse OneDrive, mesmo fora do sandbox. Launcher agora falha explicitamente; não usa base pessoal como fallback. |
| Espaço em disco | Recuperado parcialmente | Houve zero bytes livres/`SQLITE_FULL`. Removidos somente classes intermediárias e `node_modules` criados nesta execução. Logs e fontes preservados; nada de limpeza geral do computador. |

As dependências frontend foram obtidas conforme o lockfile, sem scripts de instalação; os 118 testes, TypeScript, bundle e lint foram executados. A cópia temporária de `node_modules` foi removida depois da validação para recuperar espaço. O lint terminou sem erros, com avisos preexistentes; o bundle advertiu sobre chunks grandes.

## Comandos reproduzíveis

Execute da raiz, usando o executável Python que contém as dependências necessárias. Os valores de `FISCALSTUDY_RSCRIPT` e `FISCALSTUDY_R_LIBS` devem apontar para instalações já existentes. Não publique valores pessoais de ambiente.

```powershell
# B — build/test-compile, testes unitários, integração e arquitetura
python scripts/validate-backend-temporary.py test-compile test

# H — ARTIFACT_ROOT é impresso por B; usa uma nova base sintética e porta efêmera
python scripts/homologate-isolated-http.py '<ARTIFACT_ROOT>' --pdf

# E — canários sintéticos contra overrides herdados
$env:FISCALSTUDY_TEST_ARTIFACTS='<ARTIFACT_ROOT>'
python scripts/test_isolated_environment.py

# P — ingestão Python (5 + 4 + 2 testes)
python -m unittest discover -s tests -p test_inventory_integrity.py
python -m unittest discover -s tests -p test_pipeline_resilience.py
python -m unittest discover -s tests -p test_complete_ingestion_lifecycle.py

# F — instalar somente dependências travadas antes de repetir a bateria frontend
npm --prefix frontend ci --ignore-scripts
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run lint
node --test scripts/test_isolated_frontend.mjs

# R — saída descartável; algoritmos originais preservados
python scripts/validate-r-temporary.py
git diff --check
```

Nesta máquina, B usou Python 3.13, JDK 17, R 4.5.1 e locale `C` na execução de validação. O build/test frontend foi separado em TypeScript (`tsc -p ... --tsBuildInfoFile <temp>`) e Vite (`build --configLoader runner --outDir <temp>`), pois saídas no OneDrive falham.

B gera um POM com as mesmas dependências/plugins e fontes/resources absolutos do projeto original. Apenas artefatos e bases de teste ficam no diretório temporário. Referências Java/R mantêm contratos de caminhos relativos; não são um snapshot imutável. R referencia fontes e testes, copia apenas fontes selecionados e duas referências versionadas exigidas pelos testes. Nenhum diretório `db/`, histórico pessoal ou vault é descoberto ou copiado. Não apague recursivamente junctions sem conferir seus destinos.

## Resultado por funcionalidade

Os números de classes abaixo são subconjuntos dos 459 testes, não contagens adicionais. B terminou `BUILD SUCCESS`, 459/0/0/0, em 155 segundos. H iniciou e encerrou somente suas próprias JVMs.

| Funcionalidade | Estado | Evidência/comando e resultado | Arquivos modificados | Pendências |
|---|---|---|---|---|
| Criar/gerenciar concursos | PASS | B: `ConcursoCreationIntegrityIntegrationTest` 3/3; H: criar, arquivar, ativar; IDs/slug repetidos → 409, concorrência com vencedor único, PUT continua disponível. | `ConcursoRepository*`, `ConcursoController`, `EditalImportService`, exceção/handler e testes | CI/revisão humana |
| Persistência curricular | PASS | B: importação/pós-edital/repositório; `EditalContestScopeIntegrationTest` 7/7. Concurso vazio fica vazio; acesso por ID alheio → 404; exclusão com falha reverte tópicos; colisão concorrente não sobrescreve outro currículo. | `EditalRepositoryImpl`, `EditalController`, exceção/handler e regressões | Integração visual #107 |
| Ingestão/classificação | PASS sintético | P: 11/11. B: `IngestionPipelineServiceTest` 8/8, ambiente 3/3. H: PDF gerado, upload, Python real, `AWAITING_REVIEW`, staging isolado, classificação explícita e histórico. | `IngestionPipelineService`, testes de ambiente/parser, roteiro H | Curadoria de acervo real fora desta homologação |
| Respostas/tentativas | PASS | B: identidade/retry/anotações. H: resposta errada, replay estável, payload divergente → 409, um `ANSWER_SUBMITTED`, anotação E3 e resumo coerente. | Sem alteração no algoritmo de tentativas; regressões existentes e H | UI/reload #107 |
| Sessões completas | PASS | B: integridade 11/11, transação 3/3; H: iniciar, encerrar, registrar, retomar após reinício. Material de outro concurso → 400 sem recibo/evento/progresso. | `StudySessionService`, regressões de transação | Sessão pessoal não executada |
| Idempotência/atomicidade | PASS | B: HTTP 500 injetado antes do evento mantém progresso/recibo intactos; retry confirma uma vez. Exclusão curricular abortada mantém edital e tópicos. Corridas de criação protegidas no SQL. | Serviços/repositórios/handlers citados | Não equivale a prova formal contra toda falha física |
| Recuperação após interrupção | PASS nos cenários testados | H: reinício preserva concursos, recibos e staging do PDF; B: perda de confirmação, retries e rollback de falhas injetadas. | Staging configurado por instância; H e testes | Queda de energia física não simulada |
| Isolamento entre concursos/instâncias | PASS sintético | B: escopo curricular/material, testes Maestro/Robin Hood; E: 3/3 e canário intacto, mesmo com datasource/JSON/origem herdados. Parser não busca currículo de Araguari como fallback. | Repositório/serviços; launchers; E | Nenhum teste na base pessoal |
| Histórico e revisões | PASS de software | B: histórico 3/3, calendário 4/4, ordenação/taxonomia e casos não avaliáveis; H: anotação/histórico do erro. Tentativas sintéticas mantêm `AUTOMATED_TEST`, sem promoção a evidência pessoal. | H; contratos existentes preservados | Não demonstra retenção/aprendizagem |
| Backup/restauração | PASS sintético | B: foundation 5/5 e persistence 7/7; H: backup online, cópia restaurada, `quick_check`/FK, dados preservados, base ativa intacta e reinício explícito. | H; serviços existentes preservados | Restauração pessoal proibida nesta tarefa |
| Proxy 8080/18080 | PASS HTTP | Launcher UI usa 15173/18080, loopback e porta estrita; 2/2 testes com API real sintética. Backend isolado permite a origem dessa UI, sem editar Vite/componentes da outra frente. | `start-isolated-frontend.mjs`, `start-isolated.ps1`, teste, README | Consolidar com #107 após revisão |
| Inicialização convencional | BLOCKED | `start-isolated.ps1 -Port 18080 -FrontendPort 15173` reproduz impossibilidade de escrita no OneDrive, agora com mensagem explícita. B/H viabilizam homologação mantendo fontes no local. | README, launchers, executores temporários | Resolver permissões/espaço do ambiente; não mover projeto sem autorização |
| Ferramentas de contexto | BLOCKED para gravação | `task update` → `unavailable/OSError`; `context.py update` → `unavailable/FileNotFoundError`. `doctor` viu grafo stale e FTS5 disponível sem índice. Fallback: fontes/Git; tarefa registrada com renderer do repositório via ferramenta de arquivos. | Registro `TASK-2026-12-15-A.md` | Reindexar após escrita no checkout funcionar |

## Defeitos reproduzidos e correções

| RED observado | GREEN / correção |
|---|---|
| POST com mesmo concurso/slug retornou 200 e sobrescreveu cadastro | Criação exclusiva no banco, 409, atualização explícita preservada; 3 regressões. |
| Material de concurso B avançou ao registrar sessão de A (HTTP 200) | Validação dentro da transação, antes do evento; HTTP 400 e nenhum efeito persistido. |
| Currículo/tópicos de B puderam ser lidos/alterados/excluídos pela rota de A; 4 testes falharam | Verificação de propriedade e retorno vazio sem fallback global; 7 testes finais. |
| Falha ao excluir edital deixou seus tópicos apagados | Exclusão transacional com rollback, comprovada por trigger sintético. |
| Duas gravações de tópico em currículos distintos retornaram `[200,200]` | UPSERT condicionado ao concurso e edital; uma gravação e um conflito. |
| Parser do concurso vazio recebeu tópico `foreign` de Araguari | Removidos tanto o fallback por cargo quanto o fallback curricular explícito. |
| Overrides de Spring redirecionaram o teste para um canário e alteraram seu SHA-256 | Configuração sintética com precedência suficiente e ambiente de testes filtrado; 3 testes GREEN, canários intactos. |
| Ingestão ignorou Python, project-root e diretório da instância; 3 testes RED | Reutilização de `DatabasePaths`; Python explícito; staging sob o diretório da base; PDF real sintético e retomada aprovados. |

Não foi instalado `mockito-inline`: um teste inicial encontrou o MockMaker sem suporte a construction mocks. A separação pequena `startExtraction` preserva o processo real e permite substituir só a fronteira externa na regressão do parser. O teste final com PDF executa o processo Python genuíno.

## R, revisão independente e limites

R standalone inicialmente: 1050 verificações PASS e 13 falhas de acesso/saída no OneDrive. Tentativas intermediárias em diretório temporário identificaram referências de teste ausentes; elas foram fornecidas explicitamente, sem alterar algoritmos ou asserções. Resultado final de `validate-r-temporary.py`: **1151 verificações PASS, zero falhas**, exit 0, 203 segundos. A verificação do artefato de intervenção usa a referência versionada exigida pelo teste; não equivale à regeneração científica nem à validação pessoal.

### Standards

Dois P1 identificados na revisão estática independente (overrides de ambiente e corrida de tópicos) foram reproduzidos e corrigidos. Reavaliação: zero achados abertos; extensão da configuração de ingestão também sem novos achados. Revisores não executaram testes nem alteraram arquivos.

### Spec

Três achados (os dois anteriores e fallback da ingestão para outro concurso) foram corrigidos e reavaliados. Zero achados abertos nos pontos examinados. Isto não substitui a revisão do mantenedor nem o CI.

Event Store de produção continua append-only. Nenhuma mudança em FSRS, modelos científicos, autoridade experimental, sincronização externa ou base pessoal. Fixtures verificam software; não demonstram eficácia pedagógica. Gates ainda separados: CI do HEAD publicado, jornada visual #107 e autorização do mantenedor para qualquer primeira sessão pessoal.
