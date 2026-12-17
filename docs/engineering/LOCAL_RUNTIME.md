# Inicialização local — Fase 3

O launcher mantém código, dependências e dados separados. O padrão é **synthetic**, com origem `AUTOMATED_TEST`; não abra o ambiente pessoal durante a homologação. A instalação pessoal depende da integração humana das PRs, do gate e de autorização explícita do mantenedor. Nenhuma sessão de estudo é iniciada automaticamente.

## Integração humana

1. Conferir os HEADs e checks atuais das PRs #109 e #114; revisar e integrar #109, depois reconciliar #114 com a main e integrar #114.
2. Revisar e integrar a cadeia #106 → #108 → #111. Após cada merge da mãe, reconciliar a filha com `origin/main`, testar e mudar a base para main, conforme `AGENT_PR_WORKFLOW.md`.
3. Reconciliar #115 com a main integrada e testar antes de integrar. Ela contém somente correções novas sobre #111. A composição descartável local não é uma PR e não deve ser publicada.
4. Em um checkout limpo escolhido pelo mantenedor: `git fetch origin`, `git switch main`, `git pull --ff-only`. Se houver alterações locais, preservá-las antes de trocar de branch. O projeto não precisa ser movido.
5. Executar o roteiro synthetic abaixo. Resolver o espaço livre antes da preparação pessoal; não usar o volume USB detectado nem excluir checkouts/caches indiscriminadamente.

## Preparar e iniciar

PowerShell na raiz do checkout integrado:

```powershell
./scripts/start-local.ps1 doctor
./scripts/start-local.ps1 prepare -InstallFrontend
./scripts/start-local.ps1 start
```

`prepare -InstallFrontend` instala apenas as versões do `frontend/package-lock.json`, fora do checkout, com `npm ci --ignore-scripts --no-audit --no-fund`. Não instala Java, Python, Maven ou R. Omita `-InstallFrontend` nas próximas preparações quando o lockfile não mudou. O backend usa Maven offline e um teste de bootstrap sintético para preparar classes e classpath; a compilação e os logs ficam nos artefatos. Se faltarem JARs, configure o Maven existente e aqueça o cache das dependências do POM; o launcher não faz downloads Maven.

Abra **http://127.0.0.1:15173** e mantenha a janela do launcher aberta. A API usa **127.0.0.1:18080**. O launcher valida identidade, origem e caminho da API e testa o proxy antes de informar PASS. `Ctrl+C` encerra os processos próprios. Em outra janela, no mesmo checkout e com a mesma configuração:

```powershell
./scripts/start-local.ps1 stop
```

O token administrativo temporário está no campo `token` de `%LOCALAPPDATA%/FiscalStudy/synthetic/artifacts/runtime.json`. Copie-o localmente para **Token administrativo**, na Central de Ingestão, quando precisar homologar operações administrativas. Não versione esse arquivo nem compartilhe seu conteúdo. O frontend guarda o token apenas em memória. O arquivo de runtime é removido ao encerrar normalmente.

## Diretórios e precedência

Use `-Config C:\caminho\runtime.json` nos quatro comandos. O JSON aceita:

| Componente | Chave | Padrão |
|---|---|---|
| Ambiente | `environment` | `synthetic` |
| Código | `codeRoot` | checkout que contém o launcher |
| Operacional | `dataDir` | `%LOCALAPPDATA%/FiscalStudy/<ambiente>/data` |
| Staging SQLite | `stagingDir` | `%LOCALAPPDATA%/FiscalStudy/<ambiente>/staging` |
| Acervo | `materialsDir` | `%LOCALAPPDATA%/FiscalStudy/<ambiente>/materials` |
| Backups | `backupDir` | `%LOCALAPPDATA%/FiscalStudy/<ambiente>/backups` |
| Compilação, logs, analytics, cache Vite | `artifactsDir` | `%LOCALAPPDATA%/FiscalStudy/<ambiente>/artifacts` |
| Dependências frontend compartilhadas | `dependenciesDir` | `%LOCALAPPDATA%/FiscalStudy/dependencies/frontend` |
| Repositório Maven | `mavenRepository` | `%USERPROFILE%/.m2/repository` |
| Ferramentas | `javaHome`, `mavenHome`, `python`, `node`, `rscript`, `rLibs` | instalações/caches existentes |
| Portas | `backendPort`, `frontendPort` | `18080`, `15173` |

Os caminhos no JSON devem ser absolutos, com barras `/` ou `\\` escapadas. `%VAR%` dentro do JSON não é expandido. Os diretórios de código, dados, staging, materiais, backups, artefatos e dependências não podem coincidir nem se conter. O preflight realiza sondas próprias de escrita, sem abrir bancos. O ambiente synthetic recusa diretórios de dados preexistentes sem seu marcador e recusa marcadores de outro ambiente. Não aponte synthetic para diretórios pessoais.

As opções do JSON prevalecem na configuração do launcher. Ele seleciona um JDK **17 completo**, ignorando o Java 8 do PATH; o entrypoint PowerShell seleciona Python com PyMuPDF. Variáveis herdadas `SPRING_*`, `FISCALSTUDY_*`, `VITE_*` e opções de injeção Java/Node não substituem os caminhos e a origem do processo filho. Propriedades Spring explícitas fixam datasource, staging, backup, acervo, loopback, CORS e Anki desligado. A publicação recebe caminhos CLI explícitos; eles prevalecem sobre defaults Python de ambiente. O proxy Vite do launcher aponta sempre para a porta selecionada, mesmo quando `VITE_API_TARGET` herdada aponta para 8080.

`npm run dev` e os launchers isolados antigos continuam disponíveis para desenvolvimento. Para a inicialização conjunta, use `start-local.ps1`; não combine manualmente um Vite em 8080 com API em 18080.

## Espaço e recuperação

O preflight exige 128 MiB livres para iniciar, 256 MiB para preparar e 384 MiB antes de instalar dependências frontend. São reservas mínimas técnicas, não capacidade suficiente para um acervo pessoal. O diagnóstico local encontrou C: muito próximo do limite; prepare capacidade adicional em volume fixo local antes do uso pessoal. Ferramenta de metadados, sem limpeza e sem abrir SQLite/PDFs:

```powershell
python scripts/diagnose-local-storage.py --checkouts-root 'C:\caminho\Fiscal study'
```

Estimativa de planejamento, não medição de dados pessoais: com 4 KiB por questão e 2 KiB por evento, 10 mil questões + 100 mil eventos representam aproximadamente 234 MiB brutos; índices, páginas livres, projeções e WAL acrescentam espaço. Dez backups completos de um banco de 500 MiB consomem cerca de 5 GiB. Cem PDFs de 10 MiB consomem cerca de 1 GiB; imagens renderizadas e OCR podem superar o tamanho dos PDFs. Reserve também uma cópia para restauração. Meça o crescimento real durante o uso e dimensione a retenção de backups; não aplique limpeza automática ao Event Store.

Porta ocupada: o launcher informa a porta e recusa iniciar; investigue `Get-NetTCPConnection -LocalPort <porta>` ou escolha outra porta no JSON. Ele não encerra processos descobertos. `stop` verifica token, runId, PID, origem e banco antes de pedir shutdown. Se o supervisor foi interrompido abruptamente e restou `runtime.json`, inspecione os logs e a identidade da API; não remova estado nem finalize PIDs sem verificar a propriedade. Extrações próprias são canceladas e persistidas como `CANCELLED` no encerramento do contexto, permitindo retomar o processamento. O wizard conserva a identidade da operação e o plano congelado durante os retries na mesma instância; uma criação independente recebe outra identidade.

## Instalação pessoal — somente após decisão humana

Criar um JSON separado, por exemplo `runtime-personal.json`, contendo `{"environment":"personal"}` e, se necessário, caminhos absolutos para outros diretórios locais. Isso utiliza **outros diretórios**, sem copiar nem converter o banco synthetic. Depois de liberar espaço e autorizar o ambiente pessoal:

```powershell
./scripts/start-local.ps1 doctor -Config C:\caminho\runtime-personal.json
./scripts/start-local.ps1 prepare -Config C:\caminho\runtime-personal.json -AuthorizePersonal
./scripts/start-local.ps1 start -Config C:\caminho\runtime-personal.json -AuthorizePersonal
```

O comando prepara/inicia a aplicação; iniciar a primeira sessão REAL_STUDY continua sendo uma decisão do mantenedor. Esta missão não executa esses comandos pessoais. Para encerrar, usar `stop -Config` com esse mesmo arquivo. Não alterar ACLs globais, desativar proteções do Windows ou mover o projeto para contornar erros.
