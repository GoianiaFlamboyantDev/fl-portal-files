# Download sincrono compativel — 2026-10-17

## Contrato com o navegador

Por solicitacao expressa do usuario, a URL existente de shortcode/NAS deve
terminar em download normal, sem pagina de preparacao, JavaScript, polling do
navegador ou JSON intermediario. A referencia e portal-media_lib.php: resposta
HTTP 302 para o servico que entrega os bytes. URLs existentes permanecem.

Nivel 1 mantem redirect imediato e stream original. Em 2/3/4, o PHP aguarda a
copia protegida na mesma requisicao, sem emitir corpo/headers de progresso;
quando ready, revalida politica/permissoes/snapshot e devolve 302 para /files/JWT.
O browser segue o redirect e recebe 200 ou 206. HEAD/Range/If-Range continuam no
files. Nao entregar bytes do original como atalho enquanto prepara uma copia.
Protecao OOXML/criptografia requer a copia completa antes do primeiro byte.

## Implementacao e estado

Fila, worker e POST/GET /v1/jobs permanecem internos ao servico. O PHP realiza
consultas de status servidor a servidor via APISIX/HTTPS e conserva a intencao
idempotente durante a espera. awaiting_password pode reenviar a senha autorizada
apos restart, com limite de tentativas e sem persistir plaintext.

A sessao salva apenas identidade tecnica (request_id/job_id/data), nunca senha.
O lock e liberado antes da espera, para nao bloquear outras abas. Onde a sessao
permite escrita, a copia pronta permanece associada ao contexto, facilitando
retomadas ate expirar. READ_ONLY_SESSION conclui a mesma requisicao sem escrever
sessao; uma nova chamada inicial pode gerar nova intencao. Range/HEAD na URL final
JWT permanecem vinculados a mesma copia imutavel. Estados terminais em cache
permitem nova intencao no proximo pedido autorizado.

Foram removidos HTML/JS, respostas _files_poll e a continuacao _files_job.
short_public_download.php volta a registrar o acesso normal uma vez por chamada.

## Limites operacionais e erros

CFG->files_service_prepare_wait_seconds e opcional, inteiro de 1 a 240 segundos,
com default 240. O limite inclui criacao/consultas da API; cada cURL e limitado
pelo tempo restante, no maximo 15 s. O PHP ajusta seu tempo de execucao com margem;
as rotas atuais do Moodle no APISIX usam read timeout 300 s.
Nao enviar espacos/HTML como keepalive: isso impediria emitir o redirect.
A espera ocupa um worker PHP, embora a criptografia rode no worker Node/Java.
Dimensionar a capacidade PHP/fila para a concorrencia esperada.

Timeout, job failed/cancelled/expired ou mudanca de autorizacao impedem o download
com erro HTTP e referencia segura de log, sem fallback para original. Logs podem
incluir apenas codigo tecnico permitido da falha de preparacao. Nao alegar que
uma falha de preparacao foi resolvida apenas por remover a tela de progresso.
Se houver nova falha real, correlacionar portal_files_download_failed e
portal_files_preparation_failed, sem divulgar senhas/tokens/SQL.

## Regressao executada

my_scripts/tests/portal_files_sync_download_test.js no repositorio Moodle usa
PHP e API Node reais, arquivos DOCX descartaveis e doubles apenas do cadastro e
da sessao Moodle. Verifica 302 vazio (sem HTML), arquivo completo, Range/If-Range,
HEAD, copia reutilizada, lock liberado, READ_ONLY_SESSION, original sem job,
falha, timeout e politica alterada. Nao acessa PostgreSQL real nem altera dados.
Executar localmente com Node 24, PHP/cURL e dependencias app do portal-files;
PORTAL_FILES_ROOT pode indicar uma copia local diferente do servico.

A alteracao de comportamento esta no helper PHP montado pelo Moodle e no
shortcode. A mudanca PHP nao exige rebuild nem publicacao de rotas novas. A verificacao no
ambiente implantado depende de recarregar a URL; se opcache nao revalida arquivos,
reiniciar somente web do Moodle. Especificacoes foram atualizadas para substituir
a estrategia anterior de pagina/polling do navegador.

## Falha de preparacao identificada no ambiente

O novo diagnostico mostrou webdav_metadata_error. Um HEAD somente leitura do
mesmo documento no Nextcloud retornou HTTP 200 com a configuracao media e HTTP
401 com files. Foi conferido que conta, tipo e baseUrl eram iguais; apenas a
senha desse alias estava desatualizada no files. Ela foi corrigida no .env local
e remoto, sem alterar segredos JWT ou outras configuracoes. Valores nao sao
registrados nesta especificacao. Compose e loadConfig foram validados.
Como o Docker carrega env_file ao criar o container, aplicar a correcao com
./web-server.sh recreate no portal-files. Reiniciar apenas o mesmo container nao
recarrega variaveis do .env. Depois repetir a URL de download. Nenhum reinicio
remoto foi executado automaticamente.


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.
