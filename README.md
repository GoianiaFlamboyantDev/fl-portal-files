# fl-portal-files

Entrega documental com quatro níveis. O PHP resolve pasta/unidade, permissões e senha; o serviço valida o pedido e entrega os bytes. Nível 1 faz streaming direto. Nível 2 prepara cópia com PortalFilesCopyId; 3 e 4 também criptografam com a senha de unidade/usuário recebida por canal interno. Originais permanecem intactos.

## Configuração e início

1. Configure a URL de um usuário de **gravação de log** no PostgreSQL existente via variável `FILES_LOG_DATABASE_URL`. O serviço não cria tabelas, lê cadastros, resolve senhas ou executa migrations. Schema de 12 campos e CHECK 2/3/4 deve estar disponível, sem trigger que exija campos removidos.
2. Revise e aplique, no processo de implantação do Portal, a migration complementar `especificacao_ia/13 - snapshot-senha-e-consulta.sql` (ou sua cópia em `arquivo/implantacoes`, que também publica permissões). Ela corrige o tamanho do ciphertext da unidade e preserva senhas históricas em tabela separada. As demais tabelas já são premissas existentes. Execute `node app/scripts/configure.js`. Ele gera segredos files independentes e migra somente aliases/endereços técnicos de storage do `.env` herdado. Faz backup privado do arquivo anterior. Revise `.env` e `.env.example`, aliases, volume de origem, portas, nomes DNS/SAN de TLS e IPs de rede privada.
3. Execute `./web-server.sh build` e `./web-server.sh start`. HTTP interno alternativo: `./web-server.sh up`. HTTPS do servico em `HOST_BIND:FILES_HTTPS_PORT` (443 por padrao); download e API autenticada de jobs usam essa porta. O listener 9443 permanece em localhost para compatibilidade/administracao. Node 3010 nao e publicado.
4. Habilite o PHP com os mesmos segredos: `node app/scripts/configure.js --api-url https://PORTAL/files-api --public-url https://PORTAL/files --php-private /CAMINHO/ambiente/local/myservices/utils/portal-files_private.php --ca-file /CAMINHO-PHP/CA-CONFIAVEL.pem`. No Moodle deste ambiente, configurar CFG no template env-dev/conf/moodle/config.php, como no media; a URL do gateway usa a cadeia publica do sistema. O parametro opcional de CA so e necessario para outra topologia com certificado proprio. Validação TLS permanece habilitada. `.php` privado não deve ser versionado.
5. Configure a rota APISIX `/files` e `/files/*` para o proxy de download, conforme exemplo em deploy. Publicar somente `/files-api/v1/jobs` e subpaths de status para a API autenticada; nunca `/v1/*` genericamente, metricas ou administracao. Revise nomes/upstream e confiança TLS no ambiente antes de aplicar. A tarefa de desenvolvimento não altera o gateway em produção.
6. Configure `$CFG->files_service_storage_aliases` quando conexão/unidade precisar alias próprio. Para arquivos locais, `$CFG->files_service_local_roots` deve corresponder à raiz montada em `/mnt/synology` no container. Pastas compartilhadas precisam unidade explícita para herança/senhas; não inferir da sessão.

Segredos podem vir de variáveis do processo PHP (`FILES_SERVICE_ENABLED`, `FILES_SERVICE_URL`, `FILES_SERVICE_API_URL`, `FILES_JWT_SECRET`, `FILES_INTERNAL_JWT_SECRET`, `FILES_SERVICE_CA_FILE`) ou de `$CFG`; o arquivo privado é alternativa para configuração pareada. Sem configuração a integração não habilita o serviço, e arquivos com nível protegido cadastrado falham fechados em vez de expor original.

## Fluxo no navegador

Shortcode e NAS cadastrado verificam política antes de qualquer HTML/bytes originais. Em 1, PHP devolve 302 imediato com JWT. Em 2/3/4, o PHP aguarda a copia na mesma requisicao, sem HTML/JavaScript/JSON de progresso, e responde 302 para `/files/<JWT>` somente quando ready, como o redirecionamento media. Browser acessa files via APISIX, com GET/HEAD/Range/If-Range. Password não vai no link ou no token.

Senha de unidade/usuário é descriptografada **no PHP** com `fn_decrypt_text(..., unidade_id::varchar)`. A pasta com nível 0 herda a unidade. Nível 4 exige um único registro vigente do usuário. Ausência/chave errada/ambiguidade bloqueia. O campo de cadastro da senha precisa comportar o ciphertext PGP/Base64; `varchar(16)` é incompatibilidade a corrigir na implantação existente.

## Processamento, estado e log

DOCX/PPTX/XLSX: alteração pontual de propriedade ZIP/XML, comparação de entradas e criptografia Agile via officecrypto-tool com verificação após descriptografar. DOC/PPT: POI/HPSF somente nível 2, comparando streams OLE; criptografia legada, PDF e formatos não homologados falham sem conversão/downgrade.

Estado/fila/cópias/outbox em volume Docker `files-data`, um coordenador por volume. Senhas só em memória e IPC com worker isolado. Restart antes de ready requer reenvio da senha pelo PHP; ready permite retomada sem banco. Preparação serial, limites configuráveis e TTL de cópia.

Adaptador PostgreSQL isolado em `app/src/audit/adapters/postgres.js`, somente INSERT/UPDATE parametrizados. Uma linha por copia_id, dois hashes SHA-256 de 32 bytes; sem updated_at/deleted_at/not_deleted. Range não cria linhas novas. Conclusão exige cobertura integral observada, nunca um único 206. Falha inicial impede corpo; falha final entra em outbox para retry. `FILES_LOG_BACKEND=file` é alternativa durável explícita, útil também em homologação, sem fallback automático.

## Limpeza diária às 05h

O container instala `/etc/cron.d/portal-files`: `0 5 * * *`, no fuso `TZ` (padrão America/Sao_Paulo). `scripts/cleanup-temp.js` remove temporários de jobs encerrados e órfãos, preserva preparações em execução e não remove manifestos/cópias prontas/logs. A retenção de cópias é feita pelo serviço a cada 30 s, respeitando streams ativos. Reinício não depende de cron do host. Verificação: `docker compose exec files cat /etc/cron.d/portal-files`.

## Operação e testes

`web-server.sh`: check, build/start/up/stop, logs, health/ready, metrics, active-streams, token-dev, exec e code-update. `CODE_UPDATE_REPOSITORY_URL` deve ser configurado; não há URL inventada nem vínculo automático ao repositório media. O instalador exige origem explícita, aplica permissões/systemd conforme opções herdadas.

Testes: `cd app && npm ci && npm test`. Teste cruzado PHP: definir TEST_PHP_HELPER para o arquivo de teste entregue. PostgreSQL: TEST_PG_URL **somente de banco isolado preparado para teste**. POI: `java -jar /opt/portal-files/poi-helper.jar --self-test`. Nenhum teste deve apontar ao banco real ou alterar originais reais.

Não confundir testes de preservação estrutural com homologação visual de todos os documentos institucionais/clientes Office. Em produção, revisar dados de conexão, gateway, certificados e cadastro antes de liberar tráfego. Especificação normativa em especificacao_ia.

## CRUD e consulta de cópias

Unidade add/edit permitem nível e senha; pasta add/edit permitem nível 0..4. A view `arquivo/view_filecopy_seguranca_detalhes` lê ID e hash no navegador e exibe dados do download e senha histórica por consulta autorizada. Arquivos criptografados são identificados pelo hash do envelope; não há upload do documento. Além das permissões CRUD, exige siteadmin ou username explicitamente em `$CFG->files_service_audit_admins` (este limitado à própria tenancy). Detalhes e limitações de logs antigos no documento 14. Não devolve a senha atual como se fosse a histórica.

Implantação exclusivamente manual: scripts numerados portal_files_01..04 em repositorio/implantacoes/implantacao_a_realizar/usuario_senha, acompanhados de portal_files_LEIA-ME.md. Esta pasta é a referência para execução pelo responsável. Nenhum script deve ser executado automaticamente nesta tarefa.

A role de conexão de log é `files_log_usr`. O snapshot usa `id bigserial PRIMARY KEY` e `copia_id UUID UNIQUE`; joins e idempotência permanecem por `copia_id`.


Atualizacao 2026-10-17: veja `especificacao_ia/15 - configuracao-e-gateway.md` (documento 15) para variaveis efetivas, TLS, Google, timeout dos conectores e rotas APISIX. Esta revisao entrega codigo/configuracao; validacao do ambiente apos recriacao/publicacao permanece operacional.

## PostgreSQL e diagnostico de entrega

Quando FILES_LOG_DATABASE_URL usa srv-db_portal, configurar ALIAS_SRV_DB_PORTAL com o IP do PostgreSQL; o Compose adiciona o nome ao container files. ready/log_degraded indica falha de auditoria e bloqueia a entrega protegida ate confirmar persistencia. Consulte o documento 19 para diagnostico e testes. Manter copia local e servidor sincronizados; aplicar extra_hosts/.env por recreate.

## Repositório e atualização do servidor

Repositório oficial em https://github.com/Fundacao-Logosofica-BR/fl-portal-files.git, branch main. Instalação exige Git, Docker Compose, Node.js e npm. Configurar acesso SSH de leitura ao repositório ou CODE_UPDATE_GITHUB_TOKEN no ambiente do operador. Neste servidor, a URL HTTPS é resolvida pelo Git para o alias SSH github-fl-portal-files, com a chave de autenticação já cadastrada no GitHub.

Para atualizar uma instalação existente

```sh
cd /srv/my_servers/fl-portal-files
./web-server.sh code-update main
./web-server.sh recreate
./web-server.sh ready
./web-server.sh office-health
```

code-update obtém os commits e valida a sintaxe. recreate reconstrói as imagens e aplica o código nos containers. Mudanças locais precisam ser salvas por commit ou stash antes da atualização. A atualização usa fast-forward, preserva o .env e interrompe se a branch tentar versionar configurações privadas.

Para instalação nova, executar web-server-install.sh com destino vazio e branch main. O instalador cria .env a partir do modelo público. Preencher os segredos e storages próprios antes de executar recreate. .env, certificados, chaves, dependências instaladas e pacotes gerados permanecem privados no servidor.
