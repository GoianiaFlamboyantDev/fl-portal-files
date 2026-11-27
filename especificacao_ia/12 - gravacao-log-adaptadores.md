---
spec_id: FL_PORTAL_FILES-SPEC-012
version: "0.5"
revision: 2026-11-01
status: implementado
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-012 — Gravação de log substituível

## Contrato de domínio
Contrato da rotina implementada, sem acoplamento ao driver PostgreSQL:
```js
// Composto/injetado na inicialização. Operações de escrita, sem consultar histórico.
class LogDeArquivo {
  async registrarInicio(registro) { /* retorna recibo durável */ }
  async consolidarResultado(evento) { /* retorna recibo durável */ }
  async fechar() { /* encerra recursos */ }
}
```
registrarInicio recebe copia_id, arquivo_id, usuario_id, nivel_seguranca, arquivo_versao, hashes SHA-256 binários (Buffer de 32 bytes), iniciado_em, created_at, arquivo_original_protegido e arquivo_original_motivo_preservacao. nivel_seguranca 2/3/4. consolidarResultado recebe copia_id, situacao e concluido_em somente quando integral comprovado, mais evento_id interno para deduplicação local. Não inclui campo novo na tabela para evento_id.

Recibo: {aceito:true, chave:copia_id}; sem id sequencial, senha, driver result ou SQL. Erros tipados: indisponivel (repetível), registro_conflitante, evento_invalido e acesso_negado; payloads sanitizados. Não definir métodos consultar, obterSenha ou resolverNivel. Datas UTC e validação de hashes/inteiros ficam no domínio.

## Uso e composição
```js
const log = criarLogDeArquivo(config.log); // única factory conhece o adaptador
await log.registrarInicio(registro);       // antes do primeiro corpo em 2/3/4
// transmitir cópia por stream, sem transação SQL aberta
await log.consolidarResultado(resultado); // somente mudança agregada
```
Handler/worker não importam pg, não montam SQL e não conhecem schema. PostgreSQL inicial pode ser substituído por API/eventos/arquivo durável implementando o mesmo contrato e mesma garantia de idempotência. Trocar só configuração/factory e os testes contratuais. Adaptador alternativo deve confirmar persistência durável; console.log, memória ou modo noop não atendem log obrigatório.

## Adaptador PostgreSQL
Arquivo app/src/audit/adapters/postgres.js: pool pequeno, limites/timeout e queries parametrizadas. Destino fixo sch_log.tb_arquivo_log; não aceitar nome de tabela vindo de request. Gravar por copia_id; não consultar cadastros, histórico ou políticas. Não SELECT 1 na prontidão. RETURNING limitado à confirmação do próprio DML é permitido; não há SELECT independente de aplicação.

Início: INSERT parametrizado com ON CONFLICT(copia_id). Em conflito, operação de escrita idempotente deve confirmar igualdade dos campos imutáveis da linha e preservar timestamps/situação; conflito divergente é erro. Um upsert com predicado de igualdade e RETURNING copia_id pode cumprir isso sem consulta independente. Não sobrescrever usuário/arquivo/hash para aproveitar UUID existente. A eventual atualização neutra só ocorre na admissão sem recibo após retry/crash, não em todo Range.

Resultado: UPDATE condicional ou upsert equivalente somente da situação/data, preservando concluido e primeira concluido_em. Se nenhum registro elegível confirmar, devolver erro; não assumir que a linha existe. Repetição de evento concluído com mesmos campos devolve confirmação idempotente. SQL parametrizado trata bigint como string/BigInt seguro e Buffer para bytea; não interpolar entrada.

Não atribuir updated_at, deleted_at ou not_deleted; não usar trigger genérico para criá-los. created_at é fornecido no primeiro INSERT e preservado. Sem migrations, criação de tabela, consultas aos cadastros ou senhas dentro do adaptador.

## Falhas e outbox
Registrar recibos/outbox em volume local com atomicidade. registrarInicio só confirma após persistência no destino selecionado; falha retorna 503 antes dos bytes. Outbox de finalização armazena evento não secreto e deduplica por copia_id + fingerprint do resultado; retry com backoff e limite de disco. Retentativa final não pode reverter conclusão já persistida. Não bloquear event loop com escrita de filesystem síncrona por chunk.

A aplicação não muda para backend que perde auditoria quando Postgres cai. Substituição é escolha de implantação explícita. Política de disponibilidade é uniforme entre adaptadores: sem confirmação do início não entregar níveis identificados; após envio, falha é reconciliada sem alegar rollback do download.

## Aceites contratuais
LOG-01: mesmo registro gravado duas vezes não duplica nem altera identidade/data.
LOG-02: copia_id igual com arquivo/usuário/hash/nível divergente falha.
LOG-03: conclusão é monotônica e primeira data estável; evento parcial posterior não regride.
LOG-04: simular timeout antes/depois de commit, retry e crash com outbox, sem duplicar.
LOG-05: substituir Postgres por gravador durável de teste sem alterar handler de arquivo.
LOG-06: instrumentação confirma que não há SQL fora do adaptador, SELECT de cadastro/log, fila no banco ou funções criptográficas chamadas pelo Node.
LOG-07: erros/logs/manifestos/outbox não contêm password ou ciphertext de senha do cadastro.

## Diagnostico operacional (2026-10-17)

Falhas de init, inicio, consolidacao, replay e pool geram codigos/etapas sanitizados, sem message, SQL ou parametros. A confirmacao inicial continua obrigatoria antes dos bytes. Resolver srv-db_portal via ALIAS_SRV_DB_PORTAL/extra_hosts; ver documento 19 para a verificacao de conexao e permissoes somente leitura.

## Origem da proteção registrada no download
O evento registrarInicio inclui arquivo_original_protegido, booleano obtido exclusivamente de job.sourceEncrypted, produzido pela inspeção do arquivo. true indica senha/criptografia preexistente preservada, false indica original inspecionado sem essa proteção e null indica informação indisponível. Não derivar esse campo do nível solicitado/efetivo, nem aceitar do navegador. Persistir nos adaptadores PostgreSQL e arquivo e incluir na identidade idempotente do log. Jobs sem o atributo permanecem null. O nível efetivo continua 2 para original protegido; nenhuma senha de origem é conhecida ou registrada. Níveis 3/4 continuam utilizando snapshot da senha aplicada pelo sistema.

Antes de iniciar uma imagem com esse gravador, executar portal_files_05_origem_protecao.sql no banco do log. Não há migração automática nem inferência retroativa. A consulta administrativa diferencia proteção preexistente, senha do sistema, ausência de senha aplicada pelo sistema e informação indisponível.

## Habilitação de senha pessoal por Unidade
arquivo_permite_senha_usuario, boolean NOT NULL DEFAULT false, permite nível 4 na Unidade e nas pastas. Senha pessoal continua global por usuário; habilitação e solicitação inicial consideram a Unidade atual ($USER->tenancy_id). Não solicitar senha pessoal em Unidade desabilitada. Trocar para Unidade habilitada verifica vigência na entrada da página principal. Views ocultam nível 4 desabilitado e services rejeitam envio forjado. Desmarcar a opção retira nível 4 da lista; configurações antigas de nível 4 são entregues com a política de senha da Unidade.

Download nível 4: usar senha pessoal vigente; na ausência, senha da Unidade com nível efetivo 3, snapshot e chave da Unidade. Sem ambas, o worker preserva primeiro qualquer proteção preexistente; para original sem proteção, prepara somente aviso-protecao-arquivo.txt contendo “É preciso definir uma senha para proteção dos arquivos desta Unidade. Procure o Administrador da Unidade para que ele possa orientá-lo.”. O portal-files envia esse aviso por stream com MIME text/plain e nome .txt. Não entrega conteúdo do documento sem a proteção exigida, não cria snapshot e não registra o aviso como download do documento. O aviso é autorizado por token vinculado ao job e à política. Nenhuma senha entra em log, JWT ou estado persistido do job.

## PDF e motivo de preservação
Ler `22 - pdf-e-motivo-preservacao.md`. PDF assinado/protegido segue a exceção de preservação byte a byte; a propriedade externa HPSF é exclusiva do fluxo Office. Aplicar o novo campo de motivo conforme o script 23/canônico 07 antes da imagem nova.
