---
spec_id: FL_PORTAL_FILES-SPEC-002
version: "0.5"
revision: 2026-10-16
status: especificado-pendente-implementacao
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-002 — Arquitetura

## Fluxo alvo
```text
Browser -> shortcode PHP
PHP -> banco Portal: arquivo, pasta, unidade, acesso, nível e senha
PHP -> POST interno /v1/jobs com nível solicitado; senha em 3/4 somente após awaiting_password para original não criptografado
files -> estado/fila em volume local privado -> worker -> cópia pronta
PHP aguarda internamente na mesma requisicao -> revalida autorizacao -> 302 /files/<token> -> bytes 200/206
Browser -> APISIX -> Nginx files -> Node -> cópia por stream
Node -> LogDeArquivo -> adaptador Postgres -> somente gravação tb_arquivo_log
```
Nível 1 pula preparação e log documental: PHP emite JWT de origem e o files abre stream diretamente. PHP não transmite corpo completo nem espera criptografia. A espera interna libera a sessão, mas ocupa o worker PHP até ready.

## Componentes
Preservar server.js, utils/jwt.js/http.js/activeTransfers.js/metrics.js e storage/registry.js + conectores. Ajustar somente rotas/identidades, validação, controle de cópia e headers necessários. Retirar cache de corpo image/* do caminho documental. Manter getMetadata/createReadStream, backpressure, GET/HEAD/Range e proxy sem buffering.

Novos módulos propostos:
- jobs/: manifestos, fila, idempotência e leases em filesystem.
- documents/ e workers/: ZIP/XML pontual, officecrypto-tool e auxiliar Java/POI.
- copies/: publicação imutável, manifesto final e retenção.
- audit/logDeArquivo.js: interface de gravação, validação do evento e retentativas.
- audit/adapters/postgres.js: único módulo que importa pg e emite SQL.
- audit/outbox/: fila local de eventos não secretos, idempotente e limitada.

ARCH-001: API e worker são processos separados; um coordenador de fila por volume no MVP. Fila local com arquivos JSON, rename atômico no mesmo filesystem, fsync e locks exclusivos. Nenhum SQLite, Redis ou tabela de jobs no PostgreSQL. Escala multi-host requer revisão específica.
ARCH-002: manifestos guardam sujeito, arquivo/versão, unidade/pasta, nível efetivo, referências/hash e estado; são suficientes para HEAD, Range, retomada e reinício, sem consultar log.
ARCH-003: senha de 3/4 permanece em memória do processo de preparação por TTL e passa ao worker por canal privado, sem argv. Após reinício, tarefa inacabada retorna à fila para detectar a proteção da origem; somente entrada sem criptografia que exige nova senha fica awaiting_password, e o PHP reenvia o pedido autorizado com senha; não há recuperação da senha pelo Node no banco. Tarefa ready continua servível após reinício pelo manifesto.
ARCH-004: original somente leitura. Worker escreve work/copies; API lê origens autorizadas para nível 1 e cópias finais para 2/3/4. Publicação atômica antes de ready.
ARCH-005: validar JWT/manifesto localmente no download; sem introspecção Moodle ou consultas de política/senha por GET/Range. Política efetiva confiada ao Portal assinante; bloqueios técnicos de alias/prefixo impedem caminho arbitrário.
ARCH-006: troca do destino de log ocorre na composição da aplicação/configuração, sem alterar download, criptografia, tokens ou armazenamentos. Sem mecanismo automático que desative log em falha do adaptador.

## Código herdado
A implementação usa /files, FILES_*, audiência fl-portal-files, chaves próprias, claims obrigatórios e private,no-store. Não manter /media de origem arbitrária no novo serviço. Não iniciar scripts com .env herdado. O banco de log não determina estado ready nem permissão para download.


## Revisao de configuracao e gateway (2026-10-17)

Veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas e validacoes. O dominio publico entrega /files e /files/* via APISIX; /files-health e /files-ready apontam para /health e /ready. A API de jobs e publicada apenas como /files-api/v1/jobs e /files-api/v1/jobs/{id}, autenticada por JWT interno e HTTPS/443; /metrics e /active-streams permanecem locais em 9443. O emissor PHP deve usar issuer fl-portal e audiences fl-portal-files (download) e fl-portal-files-api (API), compativeis com os defaults agora explicitos no .env.


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.
