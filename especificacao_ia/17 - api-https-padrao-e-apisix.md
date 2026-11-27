# API autenticada por HTTPS/443 e APISIX — 2026-10-17

## Decisao e referencia

O usuario autorizou a conectividade da API, pedindo portas padrao 80/443 ou
APISIX para permitir servidores em redes distintas. A referencia e o portal-media:
CFG->wwwbase, HTTPS publico, gateway com upstream configuravel e servico Node
na porta interna 3010. Nao foi necessario ampliar FILES_API_BIND:9443.

## Fluxo atual

PHP/Moodle -> https://<portal>/files-api/v1/jobs -> APISIX HTTPS/443
-> proxy portal-files HTTPS/443 -> Node /v1/jobs.
GET /files-api/v1/jobs/{id} -> Node /v1/jobs/{id} para consultar estado.
A rota 013-apps_07-portal-files-api.rota exige entrada HTTPS (vars scheme == https),
aceita somente GET/POST, conserva
Authorization, Idempotency-Key e corpo e remove apenas o prefixo /files-api.
/files e /files/* continuam como downloads GET/HEAD independentes.

O Nginx HTTPS expoe somente /v1/jobs e /v1/jobs/ alem de download/health/ready.
/v1 generico, /metrics e /active-streams nao sao publicados no gateway.
O listener 127.0.0.1:9443 permanece para compatibilidade/administracao.
A configuracao HTTP alternativa nao expoe jobs: senhas nunca vao por HTTP.
Os defaults de publicacao do servico sao agora HTTP 80 e HTTPS 443.

## Autenticacao, TLS e logs

A API e acessivel pela rede, mas nao e anonima: o Node exige o segredo JWT
interno, audience fl-portal-files-api, issuer, validade, jti antirreplay, escopo
prepare/status e assinatura SHA-256 do corpo. Nao adicionar OIDC que substitua
Authorization nem cache publico. A senha documental segue no corpo HTTPS,
nunca no JWT, URL ou log. Nenhuma politica ou nivel foi rebaixado.

CFG->files_service_api_url usa CFG->wwwbase + /files-api. O PHP verifica hostname
e CA usando o trust store publico do sistema; nao depende do IP do files, DNS
.local, porta 9443 ou certificado autoassinado do upstream. Somente o gateway
precisa saber APISIX_PORTAL_FILES_HOST/PORT. A rota de API exige upstream HTTPS;
a politica de confianca no upstream e a mesma ja existente para o media, sem
alterar globalmente validacao de certificados do APISIX nesta revisao.
O access log global do gateway inclui URI e pode conter JWT de downloads;
tratar esses logs como sensiveis. Pedidos de jobs levam JWT em Authorization.

## Aplicacao e testes

1. No files: ./web-server.sh recreate e health/ready.
2. No gateway: apisix -ru debug=false.
3. No Moodle: docker compose restart web, para o entrypoint aplicar o template
   env-dev/conf/moodle/config.php, preservando os demais servicos.
4. Repetir o download no navegador e conferir diagnosticos por referencia.

Foi validado em HTTPS local o helper PHP contra a API Node real por um proxy
que aplica o prefixo/regex da rota: POST retorna 202, GET do job retorna 200,
JWT invalido retorna 401 e caminhos administrativos ficam fora da rota.
Tambem foram verificados JSON fonte/renderizado, Compose e sintaxe PHP/shell.
Nginx -t passou nos modos HTTP/HTTPS na imagem oficial nginx:1.27-alpine, usando
certificados temporarios e sem rede/portas publicadas. Compose confirmou os
defaults 80/443 e o bind 9443 em loopback. O teste nao substitui validacao dos
servicos implantados: publicacao/reinicio e teste do ambiente real permanecem
operacionais, pois o acesso SSH nao esta disponivel.

## Perfil ativo e diagnóstico do gateway
Quando o APISIX usa upstream HTTPS na porta 443, o proxy deve ser criado com `docker-compose.yml` e `docker-compose.https.yml`. Usar `./web-server.sh start`, `up-https` ou `recreate`; `up` seleciona explicitamente o perfil HTTP e não é equivalente nesse cenário. `restart` somente reinicia a configuração já aplicada, sem trocar HTTP por HTTPS.

`health` e `ready` internos não comprovam publicação correta das portas nem acesso através do gateway. Conferir as labels `com.docker.compose.project.config_files`, a montagem do default.conf e as portas de `docker inspect`. Para trocar somente o perfil do proxy sem interromper API/LibreOffice:
```sh
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --no-build --no-deps proxy
```
Do ambiente Moodle, uma consulta sem token a `/files-api/v1/jobs/<UUID>` deve alcançar a autenticação interna (401), não retornar 502. Uma consulta assinada com escopo status a um UUID inexistente retorna 404/job_not_found e comprova transporte, TLS e autenticação. Não registrar nem exibir o token de teste. A validação de um download autorizado é uma etapa distinta e ainda depende da política e da preparação do arquivo.
