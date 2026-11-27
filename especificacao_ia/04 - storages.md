---
spec_id: FL_PORTAL_FILES-SPEC-004
version: "0.5"
revision: 2026-10-17
status: implementado-validacao-operacional-pendente
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-004 — Storages e equivalência com my_storage

## Fronteiras
my_storage PHP continua responsável por operações de aplicação através da fachada my_storage_*(), autoload.php e uma factory get_storage_connection() por request. Node não importa classes PHP e não deve presumir equivalência entre lib_name e alias.

Preservar o contrato existente dos conectores Node:
```js
async getMetadata(mediaRef, ctx) // size, mime, lastModified, etag
async createReadStream(mediaRef, ctx)
// {statusCode, headers:{contentType,contentLength,contentRange,acceptRanges,lastModified,etag}, body}
```
Adicionar publicação de cópia em módulo próprio. Não introduzir métodos de escrita em todos os conectores apenas para servir derivadas.

## Origens e destino inicial
FILES_STORAGES_JSON define aliases de origem local, webdav, google_drive/googledrive ou s3; credenciais por ambiente/secret protegido. FILES_COPY_ROOT é volume local persistente privado para cópias, alias lógico reservado copies. FILES_WORK_DIR é temporário separado. API lê origens autorizadas do nível 1 e copies dos níveis 2/3/4; worker escreve e publica por rename no mesmo filesystem. Fila, idempotência e catálogo técnico usam manifestos no volume local, sem banco; PostgreSQL existe somente no adaptador de gravação do log.

Esta escolha elimina a exigência anterior de destino já cadastrado em portal-media. Copiar dados do servidor original para o worker é aquisição, não exposição ao navegador. Futuro destino remoto precisa de publicador e teste de publicação atômica próprios; não é requisito do MVP.

## Tradução de paths
STO-001: classificar caminho PHP antes de normalizar barras. Em my_storage, somente prefixo literal storage/ é remoto; /storage/... é local.
STO-002: manter $STORAGE_PARAMS['mandatory_path']=$aLink->url antes de autoload.php. storage/unid_X/... seleciona configuração da unidade X. Não carregar segunda factory no mesmo request.
STO-003: mapear combinação tenant + conexao_config_id + lib_name para alias Node explícito. O mapa atual do media por lib_name sozinho não comprova equivalência entre tenants. Pode haver alias compartilhado somente quando raiz e autorização coincidirem; verificar prefixos permitidos por tenant.
STO-004: para local, remover somente raiz MY_STORAGE_PATH validada e mapear raiz correspondente no container. Não aceitar caminho absoluto arbitrário só porque allow_absolute_local=true é permitido pelo helper media.
STO-005: para WebDAV, path é relativo a baseUrl. Preservar storage/ quando pasta real sob essa base; removê-lo somente por regra explícita do alias. Não deduzir pela aparência.
STO-006: rejeitar traversal, NUL, dupla decodificação, symlinks fora da raiz e redirecionamentos de origem para hosts não autorizados. Credenciais não acompanham redirects externos.
STO-007: falha ao resolver unidade/conexão não cai silenciosamente em LocalDisk para documento gerenciado, mesmo que o bootstrap PHP legado tenha esse fallback.

## Matriz de provedores
| PHP | Alias padrão atual do media (referência) | Tratamento files |
|---|---|---|
| LocalDisk | local | Conector local com raiz explicitamente equivalente |
| WebDAV_nextcloud | nextcloud | webdav; HEAD/GET; PHP pode obter tamanho via PROPFIND, não presumir paridade sem teste |
| WebDAV_owncloud | owncloud | webdav; testar baseUrl e namespace |
| WebDAV_synology | synology | webdav ou mount local conforme configuração, sem conversão automática |
| GoogleDriveService | gdrive | Service Account/Shared Drive; arquivo binário, rootFolderId e resolução inequívoca |
| GoogleDriveDelegation | gdrive_delegation | Legado não homologado: alias no helper não implementa impersonação no Node; bloquear |
| S3 | sem alias PHP padrão no helper lido | Node tem conector; habilitar somente com mapeamento Portal explícito e homologado |

Google Drive: cache OAuth até expiração menos margem, path->ID e metadados TTL curto; cache não substitui versão/hash. Rejeitar resolução ambígua por nomes duplicados em vez de escolher primeiro silenciosamente. Não exportar documento nativo Google para Office/PDF, pois conversão viola preservação. file_id interno só pode ser resolvido após validar tenant e referência de catálogo.

Aquisição dos níveis 2/3/4 exige origem imutável/versionada ou snapshot consistente com hash esperado. Nível 1 não calcula hash integral antecipadamente; usa metadados/validadores para streaming. Baixar por stream com limite real de bytes; metadados não bastam. Não escrever na origem. Na gestão/upload pelo Portal, usar fachada my_storage e verificar consistência antes de habilitar versão.

## Política e cadastros já existentes
PHP resolve a política pelos campos unidade.arquivo_seguranca_nivel e pasta.arquivo_nivel_seguranca, herdando unidade somente quando pasta=0. Node recebe parâmetro efetivo assinado 1..4; não consulta tabelas nem replica catálogo de políticas em FILES_FOLDER_POLICIES_JSON.

Os aliases de origem podem restringir tecnicamente unidade/prefixos permitidos por configuração de storage, sem decidir nível de negócio. A autorização assinada vincula origem, arquivo, pasta, unidade, destinatário e nível. Normalizar caminhos por segmentos e conferir contenção; a configuração de alias não autoriza mudar o nível recebido.

Cadastros existentes: sch_geral.tb_arquivo(id, arquivo_nm, path, arquivo_pasta_id, conexao_id, version_nr), sch_geral.tb_arquivo_pasta(id, unidade_id, pasta_path, conexao_id, pai_arquivo_pasta_id, arquivo_nivel_seguranca) e sch_portal.tb_unidade(id, arquivo_seguranca_nivel, arquivo_senha). Somente PHP os lê. Nomes distintos dos dois campos de nível devem ser preservados.

unidade_id=0 é permitido para pastas compartilhadas. Não inferir chave ou herança nesse caso; o Portal deve resolver uma unidade real autorizada quando necessária, ou bloquear a operação ambígua. Conexão efetiva segue bootstrap my_storage validado; não introduzir precedência nova por conveniência.


Atualizacao 2026-10-17: veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas, TLS, Google, timeout dos conectores e rotas APISIX. Esta revisao entrega codigo/configuracao; validacao do ambiente apos recriacao/publicacao permanece operacional.
