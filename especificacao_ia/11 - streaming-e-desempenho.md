---
spec_id: FL_PORTAL_FILES-SPEC-011
version: "0.5"
revision: 2026-10-17
status: implementado-validacao-operacional-pendente
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-011 — Streaming e desempenho no navegador

## Princípio
Reaproveitar o caminho de entrega do portal-media: Node HTTP nativo, streams com backpressure, conectores getMetadata/createReadStream, proxy Nginx sem buffering/cache/recompressão, GET/HEAD/Range e liberação imediata de recursos ao desconectar. Otimizar o tempo até primeiro byte sem trocar autorização por cache público.

## Nível 1: caminho direto
PERF-001: validar JWT e política de pasta, abrir stream da origem e entregar bytes; sem job, Java, transformação, staging integral, inserção obrigatória em log documental ou hash integral antes de responder.
PERF-002: HEAD retorna metadados sem ler corpo. GET sem Range não deve fazer HEAD redundante quando o conector já retorna headers confiáveis. Metadata cache TTL curto e limitado pode reduzir chamadas remotas; sempre após autorização e escopado por tenant/alias/alvo/versão.
PERF-003: Range suportado pela origem deve ser repassado e validado, entregando 206 com Content-Range/Content-Length corretos, incluindo vídeo/visualizadores do navegador. Se origem ignora Range, retornar 200 completo sem fingir 206. Não baixar arquivo inteiro apenas para simular suporte parcial.
PERF-004: local utiliza fs.createReadStream e highWaterMark configurável, mantendo referência de 1 MiB da base e medindo conforme disco/rede/concorrência. Não aumentar buffers indiscriminadamente.
PERF-005: compartilhar conexões HTTP keep-alive e caches OAuth nos conectores, com limites de sockets, timeout e AbortController. Cancelar aquisição quando o cliente desconecta. Não reter streams órfãos.
PERF-006: If-Range deve usar validador da mesma versão. Para origem mutável/validador divergente, responder conteúdo completo conforme protocolo; nunca juntar ranges de versões distintas. If-None-Match/If-Modified-Since e 304 ficam evolução opcional homologada, não promessa herdada do proxy.
PERF-007: no-store é default seguro. Eventual cache privado de nível 1 exige política explícita, isolamento por autorização e TTL limitado; não habilitar cache público Nginx/APISIX para URLs autenticadas.

## Níveis 2/3/4
Preparação ocorre uma vez por intenção, com hashes calculados durante aquisição/publicação quando possível. Não reabrir todo o documento para cada request Range. Após ready, stream da cópia imutável usa o mesmo caminho local eficiente do nível 1, acrescido da validação copy_id no manifesto local e gravação pelo LogDeArquivo, sem consulta SQL. O adaptador usa uma linha por copia_id; no PostgreSQL, pool e índices; não inserir por Range nem atualizar por chunk, e não manter transação aberta durante o download.

O worker tem concorrência separada do número de streams; CPU de criptografia não bloqueia event loop HTTP. Não deduplicar cópias entre destinatários, senhas ou intenções para ganhar velocidade. Reutilização somente dentro da mesma intenção idempotente.

## Proxy/servidor e medidas
Preservar proxy_buffering off, proxy_request_buffering off, proxy_max_temp_file_size 0, proxy_cache off, gzip off, HTTP upstream keep-alive, Range/If-Range e timeouts para transferências longas. Buffer em disco do proxy não é cache de cópias. Não adicionar CDN/cache público implicitamente.

Medir TTFB, throughput, RSS agregado, streams simultâneos, conexões de storage, latência do adaptador de log e cancelamento. Testar arquivo grande, Range inicial/aberto/sufixo/inválido, If-Range divergente, HEAD, cliente lento, interrupção, origem lenta e vinte navegadores. Demonstrar memória limitada pela concorrência/buffers, não pelo tamanho dos arquivos do nível 1. Comparar base media e files no mesmo storage/cenário; não prometer ganho numérico antes do ensaio.

Pontos herdados que exigem correção no fork: parser local rejeita fim além do tamanho; conectores não uniformizam If-Range; fechamento da resposta não assegura cancelamento da leitura; cache/header presume bytes e max-age. Corrigir somente o necessário para os contratos acima, sem alterar portal-media.

Em 2/3/4, recibo de gravação inicial e estado de cobertura de intervalos vêm dos arquivos locais, sem SELECT na tabela. Nível efetivo e senha foram resolvidos pelo PHP; nem HEAD nem Range consultam unidade/pasta/usuário no banco. Cadastro de metadados e prontidão não podem introduzir consultas SQL indiretas no caminho rápido.


Atualizacao 2026-10-17: veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas, TLS, Google, timeout dos conectores e rotas APISIX. Esta revisao entrega codigo/configuracao; validacao do ambiente apos recriacao/publicacao permanece operacional.
