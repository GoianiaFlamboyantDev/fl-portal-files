# Configuracao e gateway — 2026-10-17

O .env do servidor foi usado como base por conter as configuracoes mais recentes.
As pastas locais app/nginx estavam vazias; os fontes necessarios foram copiados
uma vez para trabalho local. Depois das alteracoes, somente arquivos alterados
sao sincronizados para o servidor. Nao substituir segredos por valores do media.

## Variaveis efetivas

- FILES_HTTP_PORT e FILES_HTTPS_PORT sao os nomes consumidos pelo Compose.
  Entradas herdadas MEDIA_HTTP_PORT/MEDIA_HTTPS_PORT foram renomeadas preservando
  as portas escolhidas. PORT interno continua fixo em 3010 no Compose.
- FILES_TLS_AUTO_RENEW, FILES_TLS_RENEW_INTERVAL_SECONDS,
  FILES_TLS_RENEW_BEFORE_DAYS, FILES_TLS_DAYS e FILES_TLS_IP_ADDRESSES sao repassados
  ao proxy. CN/DNS e IPs SAN ficam no certificado; os parametros de SAN sao
  aplicados na proxima geracao/renovacao, nao alteram certificado existente valido.
- FILES_TOKEN_AUDIENCE=fl-portal-files, FILES_INTERNAL_TOKEN_AUDIENCE=fl-portal-files-api
  e FILES_TOKEN_ISSUER=fl-portal tornam explicitos os defaults. O emissor PHP precisa
  concordar; sua implementacao atual usa audiences fixas nesses dois valores.
  FILES_TOKEN_MAX_TTL_SECONDS limita o TTL dos downloads; API interna limita 120 s.
- GOOGLE_PATH_CACHE_TTL_SECONDS=300 e GOOGLE_METADATA_CACHE_TTL_SECONDS=60 agora
  configuram os TTLs reais. Zero desliga o respectivo cache. DISABLE_STORAGE_CACHE
  desliga todos os caches do conector, inclusive OAuth. Cada alias tem cache proprio.
- Credenciais Google continuam em FILES_STORAGES_JSON, num alias type=google_drive
  (ou googledrive), com rootFolderId/baseFolderId e serviceAccountJson ou
  serviceAccountFile. O arquivo precisa existir dentro do container com leitura
  autorizada, usando volume somente leitura quando externo. Os TTLs nao substituem
  credenciais nem concedem acesso a pastas; nao foi criado alias Google ficticio.
- FILES_STORAGE_TIMEOUT_SECONDS agora controla o timeout dos headers nos conectores
  WebDAV, S3 e Google (OAuth, consultas e leitura). Apos os headers, o corpo pode
  continuar por stream; cancelamento pelo cliente continua propagado.
- NOFILE_SOFT_LIMIT/NOFILE_HARD_LIMIT e LOG_MAX_SIZE/LOG_MAX_FILE agora parametrizam
  os limites antes fixos no Compose. CODE_UPDATE_* adicionais ficam documentados.

## Equivalencias e limites do fork

TLS, identificacao JWT, caches Google e limites operacionais tem equivalentes no
files. Cache de imagens MEDIA_IMAGE_CACHE_* e /cache/clear nao integram este servico:
midias continuam no portal-media e copias protegidas seguem manifestos/auditoria.
MEDIA_TOKEN_EXAMPLE/STORAGE/PATH/MIME/DISPOSITION/TTL_SECONDS nao sao opcoes do
create-dev-token.js do files: ele recebe um JSON de claims como argumento.
Opcoes INSTALL_* sao do instalador e precisam ser exportadas pelo administrador,
conforme web-server-install.sh; nao sao necessarias para downloads. Opcoes de
logrotate do media que nao sao lidas pelo instalador files nao foram adicionadas
como configuracoes sem efeito.

## Gateway e portas

Rotas APISIX 013-apps_07-portal-files-{download,health,ready,api}.rota no dominio principal:
/files e /files/* (GET/HEAD), /files-health -> /health, /files-ready -> /ready.
APISIX_PORTAL_FILES_{SCHEME,HOST,PORT} apontam para o proxy publico files.
URI/query/Range/If-Range sao preservados. JWT e validado pelo files; sem OIDC ou
cache publico adicional. A API de jobs usa /files-api/v1/jobs e /files-api/v1/jobs/{id}
em HTTPS/443, com JWT interno. Nao publicar /v1/* genericamente. Administracao
permanece em 127.0.0.1:9443; nao e necessario ampliar FILES_API_BIND.
O PHP usa a URL publica do gateway e a cadeia de CAs do sistema, sem IP fixo.
Veja documento 17 para o contrato atual.

O access log global atual do APISIX inclui $request, que pode conter JWT na URL.
Os logs devem ser tratados como sensiveis; a sanitizacao global nao foi alterada
nesta revisao. O proxy files omite URI/query/Authorization/corpo do seu access log.

## Implantacao e validacao

Validar Compose renderizado, sintaxe Node/shell, TTLs/timeout e testes de Range,
HEAD e If-Range antes de sincronizar. Recriar o files com ./web-server.sh recreate,
conferir health/ready; depois publicar rotas no gateway com apisix -ru debug=false.
Nao houve publicacao automatica, reinicio, SQL nem teste contra banco real.
Um certificado autoassinado exige confianca explicita onde verificacao estiver
habilitada; a configuracao global de confianca TLS do gateway nao foi modificada.

## Evidencias executadas

- Node 24.19.0: checagem de sintaxe e 16 testes, 14 aprovados, 2 opcionais
  ignorados (PHP completo e PostgreSQL isolado), sem falhas.
- Range local/remoto, HEAD, If-Range, 416 e vinte ranges WebDAV concorrentes.
- TTL Google configuravel, desabilitacao com zero, timeout nos tres conectores
  e continuidade do corpo apos headers.
- Compose HTTPS renderizado: porta 443, SAN IP, parametros de renovacao, nofile
  e logs; overrides nao padrao confirmados sem imprimir credenciais.
- TLS com certificado temporario e LibreSSL local: SAN DNS/IP, preservacao de
  certificado valido e renovacao por janela. Certificados reais nao alterados.
- Shell e JSON fonte/renderizado das tres rotas APISIX validados.
- Conectividade Google real, banco real, TLS no container e downloads pelo
  gateway dependem de validacao operacional apos recriacao/publicacao.
