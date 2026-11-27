---
spec_id: FL_PORTAL_FILES-SPEC-005
version: "0.5"
revision: 2026-10-17
status: implementado-validacao-operacional-pendente
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-005 — Operação e validação

## Implantação
Manter estrutura de Docker/Compose + Nginx e scripts operacionais da base. Projeto/API/worker fl-portal-files, rede própria, Node 3010 interno e proxy files:3010. Não colidir com ports/containers/units media. start/up-https em HTTPS, up em HTTP interno, health/logs/metrics/check/token-dev/active-streams familiares. Identidades, repositório, secrets e .env.example precisam conversão antes de iniciar código herdado.

Um coordenador de jobs por volume local no MVP; API/worker compartilham área de manifestos/work/copies/outbox com permissões separadas. Estado não fica em PostgreSQL/SQLite/Redis. Cópias e manifestos persistem a reinícios; senhas não, exigindo reenvio autorizado em awaiting_password. Node LTS/JRE/POI/dependências fixados e homologados. Não instalar ou implantar nesta revisão.

## Configuração alvo
| Variáveis | Uso |
|---|---|
| PORT=3010, HOST_BIND, TZ | Convenção herdada, timezone operacional |
| FILES_HTTP_PORT, FILES_HTTPS_PORT, FILES_TLS_* | Proxy e TLS próprios |
| FILES_JWT_SECRET, FILES_TOKEN_ISSUER, FILES_TOKEN_AUDIENCE | JWT de entrega, audiência fl-portal-files |
| FILES_INTERNAL_JWT_SECRET, FILES_INTERNAL_TOKEN_AUDIENCE | Preparação/status, audiência fl-portal-files-api |
| FILES_STORAGES_JSON | Origens técnicas permitidas; nenhuma senha documental |
| FILES_COPY_ROOT, FILES_WORK_DIR, FILES_STATE_DIR, FILES_OUTBOX_DIR | Volumes privados persistentes, sem banco de estado |
| FILES_LOG_BACKEND=postgres, FILES_LOG_DATABASE_URL | Somente adaptador de gravação do log existente |
| FILES_LOG_POOL_MAX, FILES_LOG_TIMEOUT_MS | Limites do gravador |
| FILES_IDEMPOTENCY_HMAC_KEY | Fingerprint seguro do pedido/segredo; fora dos manifestos |
| FILES_PASSWORD_TTL_SECONDS | Vida máxima em memória; restart requer reenvio |
| FILES_WORKER_CONCURRENCY=1, FILES_QUEUE_MAX_JOBS | Limites de preparação |
| FILES_MAX_INPUT_BYTES, FILES_MAX_EXPANDED_BYTES, FILES_MAX_ZIP_ENTRIES, FILES_MAX_OUTPUT_BYTES | Limites documentais |
| FILES_JOB_TIMEOUT_SECONDS, FILES_RETENTION_SECONDS, FILES_JAVA_MAX_HEAP_MB | Tempo, retenção e memória |
| FILES_ADMIN_TOKEN | Administração técnica interna |
| ALIAS_SRV_*, NOFILE_*, LOG_MAX_SIZE, LOG_MAX_FILE, LOG_HEALTHCHECK_REQUESTS | Rede, limites e logs compatíveis com a base |
| CODE_UPDATE_*, INSTALL_* | Manutenção com identidade/repositório files |

FILES_DATABASE_URL genérico, FILES_FOLDER_POLICIES_JSON, FILES_STATE_DB e FILES_JOB_SECRET_KEY das propostas anteriores deixam de integrar o contrato: não há fila SQL, réplica de política de negócio ou senha persistida. A URL do banco está confinada ao adaptador. Sem fallback a MEDIA_* e sem secrets de produção com default.

## Banco já existente e SQL
Não executar CREATE/ALTER/GRANT nem instalar pgcrypto no startup. As funções e tabelas usuario_senha existem por premissa. O arquivo 10 é referência comentada do log de 12 campos. Validar operacionalmente compatibilidade real do CHECK para 4 e de eventuais triggers; não recriar campos removidos. Prontidão usa estado/conexão do adaptador sem SELECT 1 ou consultas a cadastros. Nível 1 continua apto em degradação do log; readiness deve indicar que níveis identificados estão indisponíveis.

## Gateway, segurança e streaming
APISIX /files e /files/*, /files-health e /files-ready; API de jobs por /files-api/v1/jobs em HTTPS/443, com JWT interno e hash do corpo; administracao somente local. Sem /v1/audit/events. Nginx sem buffering/cache/gzip, preservando Range/If-Range e timeouts longos. Não registrar token, Authorization, corpo com senha ou $request bruto. Senhas documentais e JWT interno somente em canal TLS autenticado servidor a servidor. Ver 11 para caminho rápido sem fila/hash no nível 1.

## Aceites desta revisão
INT-01: pasta=0 herda unidade; pasta 1..4 explícita prevalece; valor inválido falha.
INT-02: testar 1..4 tanto por herança quanto explicitamente, inclusive pasta explícita inferior à unidade conforme regra do cadastro.
INT-03: nível 3 usa apenas senha da unidade; 4 usa apenas senha vigente do usuário; 1/2 não recebem password.
INT-04: chave em fn_decrypt_text é ID da unidade em texto; somente PHP chama a função; ciphertext truncado/inválido e chave errada bloqueiam.
INT-05: período inclusivo de usuário, fim NULL como t, ausência/ambiguidade/expiração e unidade compartilhada sem contexto são tratados sem fallback.
INT-06: monitorar SQL do files: exclusivamente DML do gravador, sem cadastros/crypto/histórico, consultas de readiness ou estado de jobs no banco.
INT-07: restart em preparação leva a awaiting_password e reenvio idempotente; ready continua com HEAD/Range pelo manifesto sem banco.
INT-08: falha do gravador impede primeiro corpo 2/3/4; falha final entra em outbox; nível 1 não depende dele.
INT-09: log tem 12 campos e aceita 4; nenhum comando acessa os três campos removidos; uma linha por copia_id e conclusão monotônica.
INT-10: swap de adaptador preserva invariantes sem editar handlers/worker/storage; executar LOG-01..07 de 12.
INT-11: URLs de shortcode e streaming media existentes permanecem; arquivo_id, usuario_id, pasta e unidade forjados/downgrade são rejeitados na integração.
INT-12: originais preservados, sem transformação de nível 1; criptografia 3/4 homologada por formato e hash final correto.
INT-13: Range/If-Range/HEAD, cliente lento/aborto, vinte navegadores, fila de um worker e limites de memória/disco medidos sem prometer capacidade numérica antes do ensaio.

Estado em 2026-10-17: codigo aplicativo e integracao entregues; configuracao e rotas atualizadas conforme documento 15. Nao foram executados SQL no servidor, funcoes com senhas reais, reinicio ou publicacao de rotas nesta revisao. Validacao operacional apos implantacao permanece pendente.


Atualizacao 2026-10-17: veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas, TLS, Google, timeout dos conectores e rotas APISIX. Esta revisao entrega codigo/configuracao; validacao do ambiente apos recriacao/publicacao permanece operacional.
