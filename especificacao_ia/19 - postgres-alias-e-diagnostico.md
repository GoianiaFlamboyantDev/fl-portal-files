# Resolucao PostgreSQL e diagnostico de entrega — 2026-10-17

## Evidencia e causa da indisponibilidade

O navegador recebeu service_unavailable do Node apos a preparacao.
/files-ready respondeu log_degraded, log=false. A auditoria inicial obrigatoria
bloqueia entrega 2/3/4 quando nao consegue confirmar persistencia; nao ignorar
esse bloqueio nem substituir PostgreSQL silenciosamente por arquivo.

FILES_LOG_DATABASE_URL usa srv-db_portal. O Moodle ja resolve esse nome por
extra_hosts e ALIAS_SRV_DB_PORTAL; o Compose files omitia esse alias.
Foi adicionado srv-db_portal:${ALIAS_SRV_DB_PORTAL:-127.0.0.1} ao servico files.
O .env recebeu o mesmo endereco configurado no Moodle; o exemplo indica que o
operador deve configurar o IP real do PostgreSQL. URL/usuario/senha do banco
nao foram alterados. configure.js preserva tambem esse alias.

## Verificacao somente leitura

Com as credenciais files e o IP do alias, a conexao PostgreSQL autenticou.
Em transacao READ ONLY foram conferidos os 12 campos do log e permissoes de
schema, INSERT, UPDATE, confirmacao do upsert/RETURNING e uso da sequencia.
Nao foram inseridos logs ficticios, lidos documentos/cadastros, executadas
migrations, alterados privilegios nem manipuladas senhas no banco.
A inspecao foi diagnostico operacional, fora do adaptador de runtime; o adaptador
continua executando somente INSERT/UPDATE parametrizados.

## Diagnostico seguro

Seguindo a observabilidade da base media, reportFailure em utils/diagnostics.js
registra reference, etapa, codigos de erro/cause e identificadores tecnicos
permitidos (schema/table/column/constraint). Nao registra message/stack, URL,
Authorization, SQL/parametros, senhas ou ciphertext. Etapas audit_init,
audit_start, audit_finish, audit_replay, audit_pool e request_files distinguem
DNS, conexao, permissao e conflito. Respostas 5xx continuam genericas e trazem
X-Files-Error-ID para correlacao. O erro original de auditoria e preservado como
cause internamente, sem alterar a protecao de acesso ou a resposta publica.

## Testes e aplicacao

Node 24: sintaxe aprovada; 18 testes, 16 aprovados, 2 opcionais ignorados, sem
falhas. Incluem diagnostico sem segredos, init degradado, entrega fail-closed,
criptografia, Range/If-Range/HEAD e vinte ranges concorrentes. Compose renderizado
confirmou o alias PostgreSQL. Nao houve teste de escrita no banco real.

Codigo, .env, .env.example, Compose, testes e especificacoes sao editados na
copia local e sincronizados com verificacao de conteudo na pasta do servidor.
Aplicar no portal-files com ./web-server.sh recreate; em seguida health/ready.
ready deve voltar a ready/log=true. Um simples restart nao atualiza o extra_hosts
nem as variaveis do container existente. Repetir o download somente apos aplicar.
Nao e necessario republicar rotas do APISIX nesta correcao. Nenhum container
remoto foi reiniciado automaticamente.
