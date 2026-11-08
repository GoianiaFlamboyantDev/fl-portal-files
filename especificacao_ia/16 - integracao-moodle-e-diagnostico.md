# Integracao Moodle e diagnostico — 2026-10-17

## Referencia obrigatoria

Antes de propor ou alterar solucoes do portal-files, consultar as especificacoes
e a implementacao equivalente do portal-media. Nesta revisao foram lidos os
cinco descritores do media, seu helper portal-media_lib.php e o bloco
CFG->media_service_* do config.php do Moodle. Reutilizar os contratos aplicaveis
(URL publica por wwwbase, alias, assinatura e caminhos) sem compartilhar segredos.
A API tecnica de preparacao e uma extensao propria do files, inexistente no media.

## Causa confirmada e configuracao

O erro de download foi reproduzido e correlacionado com o diagnostico tecnico
service_disabled na etapa service_configuration: havia cadastro/politica, mas
nao havia habilitacao/configuracao files no Moodle.
A configuracao deve ficar no arquivo fonte
fl-portal-web-server/env-dev/conf/moodle/config.php, conforme padrao existente
para media_service_*. Nao exigir portal-files_private.php quando CFG ja fornece
os valores. Segredos files sao os atuais FILES_JWT_SECRET e
FILES_INTERNAL_JWT_SECRET; nao copiar segredos media nem gerar novos.

Foram adicionados enabled, url por wwwbase + /files, api_url por wwwbase + /files-api,
jwt_secret, internal_jwt_secret, token_issuer, token_audience,
internal_token_audience, storage_aliases e local_roots.
Os aliases ativos conferidos no files sao local, nextcloud e synology.
A raiz local permitida inicialmente e /mnt/synology, correspondente ao volume do
files; nao copiar automaticamente a raiz repository do Moodle sem montagem/alias
compativel no servidor files.

## Transporte HTTPS padrao e API autenticada

O usuario autorizou a conectividade servidor a servidor e pediu portas padrao,
preferencialmente APISIX, tomando o portal-media como referencia.
api_url agora usa CFG->wwwbase + /files-api em HTTPS/443; sem IP privado ou porta
9443 no PHP. api_resolve e ca_file deixaram de ser configurados neste ambiente:
o PHP valida hostname e a cadeia publica do gateway pelas CAs do sistema.
O suporte opcional a resolve/CA no helper permanece para outros ambientes.
O certificado publico copiado antes nao e usado por esta configuracao atual.

APISIX encaminha somente jobs ao Nginx files em HTTPS/443. O Node exige JWT
interno com audience propria, escopo, validade, identificador antirreplay e hash
do corpo. Administracao permanece em localhost:9443; nao houve ampliacao desse
listener. Nao publicar endpoints de administracao nem /v1/* genericamente.
Consultar documento 17 para o fluxo e os testes atuais.

## Aplicacao operacional

O Compose monta o arquivo fonte em /docker-entrypoint-config/moodle-config.php.
O entrypoint copia e ajusta esse template para o config.php ativo no startup.
Editar somente o template nao muda a configuracao do processo em execucao:
no host Moodle, usar docker compose restart web na raiz fl-portal-web-server.
No files, aplicar Nginx/Compose com ./web-server.sh recreate. No gateway, publicar
as rotas com apisix -ru debug=false. Configuracao e aplicacao sao etapas distintas.
Nao houve acesso SSH autenticado nem reinicio automatico nesta revisao.

## Diagnostico seguro e testes

portal_files_download_failed registra reference, stage, reason, classe e codigo;
quando disponiveis, somente SQLSTATE e identificador de coluna ausente.
Nao registra SQL completo, valores dos parametros, URI, JWT, senha ou ciphertext.
A resposta ao navegador permanece generica, com referencia para correlacao.
portal_files_api_failed registra apenas HTTP status, errno cURL e codigo de erro
permitido do servico, nunca corpo bruto ou headers.

Testes locais PHP: sintaxe, assinatura, issuer/audiences configuraveis, referencia
e ausencia de segredos nos logs. Teste HTTPS isolado: resolve privado, CA e nome
validos aceitos; CA/hostname incorretos recusados; assinatura e hash do corpo
conferidos. Nao foram executados SQL, alteradas politicas ou rebaixados niveis.
Validacao real do download depende de aplicar a configuracao nos containers.
