---
spec_id: FL_PORTAL_FILES-SPEC-009
version: "0.5"
revision: 2026-11-01
status: implementado
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-009 — Estado local, log compacto e retenção

## Banco exclusivamente para gravar log
Portal-files não acessa PostgreSQL para jobs, catálogo técnico, senhas, regras, consultas de cadastros ou leitura de histórico. Seu único acesso é DML de gravação em sch_log.tb_arquivo_log, encapsulado no adaptador 12. PHP usa seu próprio acesso ao banco para toda regra de negócio. As tabelas e funções citadas já existem; não criá-las no startup.

## Estado técnico local
Uma implantação/coordenador ativo por volume privado persistente no MVP. Manifestos JSON por job/copy_id, fila local, recibos de gravação, idempotência e leases têm rename atômico no mesmo filesystem, fsync de arquivo/diretório e locks exclusivos. Não usar PostgreSQL, SQLite ou Redis como fila. Locks/leases vencidos são reconciliados no restart; não permitir dois coordenadores no mesmo volume. Evitar SMB/NFS para arquivos de coordenação.

Estados: queued -> acquiring -> identifying -> encrypting (3/4) -> validating -> publishing -> ready, com failed/cancelled/expired e awaiting_password para recuperação. Manifesto inclui arquivo/versão/hash, usuário/unidade/pasta, nível, política, referências finais e prazo. Password/ciphertext de cadastro não é persistido. Em restart, job que precisava de senha e ainda não concluiu aguarda reenvio autorizado pelo PHP, com mesma intenção/fingerprint. Manifesto ready é suficiente para streaming e retomada, sem SELECT do log.

Publicar cópia completa por rename atômico, verificar hash, depois marcar ready. Reconciliar arquivo órfão ou estado incompleto; cópia sem ready não é acessível. UUID da cópia é criado no files e guardado no manifesto, não obtido de sequência do banco. Senha fica em memória por TTL, limitada à preparação e encerrada com worker; nunca em argv, dumps intencionais ou outbox.

## Log de downloads e tentativas bloqueadas
Referência: [10 — Esquema do log](10%20-%20sch_log.tb_arquivo_log.sql).
Campos: id, arquivo_id, usuario_id INT, copia_id UUID, nivel_seguranca (2/3/4), arquivo_versao, arquivo_original_hash bytea(32 bytes), arquivo_baixado_hash bytea(32 bytes), iniciado_em, concluido_em, situacao e created_at, acrescidos de arquivo_original_protegido e arquivo_original_motivo_preservacao (contrato em 22). Não há updated_at, deleted_at, not_deleted, soft delete ou regra de exclusão baseada nesses campos.

Uma linha por cópia cujo primeiro GET começou; tentativas de inspeção PDF inconclusiva que enviam aviso são registradas como inconclusivo, sem comprovar entrega do original; Range/retry/HEAD/polling não multiplicam linhas. HEAD e preparação sem GET não significam download. Confirmar registrarInicio antes dos bytes; persistir recibo local para não gravar novamente em cada Range. Retomadas e reinícios usam copia_id como chave idempotente.

Nomes/paths/pasta/unidade são dados do cadastro, consultáveis pelo Portal, nunca pelo files. Manter hash completo da aquisição e da saída, porque sign_hash não garante SHA-256 e o cadastro pode mudar. Em 3/4 o hash baixado é do ciphertext final completo, não do Range. arquivo_versao é snapshot de version_nr, não prova isolada da versão binária. Joins feitos pelo Portal mostram metadados atuais; o log compacto não reconstrói sozinho todo o cadastro histórico.

## Resultado agregado
iniciado: primeiro GET autorizado. parcial: envio parcial sem prova integral. concluido: cobertura integral comprovada no servidor, com primeira data concluido_em. inconclusivo: sem evidência terminal suficiente. Um 200 com todos os bytes pode concluir; 206 isolado não. Para vários Range, comprovar cobertura integral de intervalos concluídos da mesma cópia/intenção, sem somar sobreposições. Esse estado técnico é local e temporário, limitado e reconciliável. Se perder evidência, preservar parcial/inconclusivo, nunca inventar conclusão.

Atualizações são monotônicas: concluido nunca regride; a primeira data permanece; parcial/inconclusivo podem progredir a concluido com evidência. Persistir só mudança agregada, sem UPDATE por chunk, polling, heartbeat ou Range repetido. Reutilização da mesma cópia não cria outra data de download; nova intenção gera nova cópia.

Falha da gravação inicial bloqueia 2/3/4. Falha final depois dos bytes gera evento idempotente em outbox local durável, com backoff; não é possível desfazer transferência já enviada. Se a própria outbox falhar, alertar e conservar estado desconhecido. Consultas de auditoria são do Portal, não existe /v1/audit/events no files. Detalhes por conexão, IP, erro e status HTTP ficam em telemetria rotacionada sem senha/token.

## Revisão do SQL modificado
O usuário removeu os três campos de controle; a referência recebida ainda tinha ck_tb_arquivo_log_exclusao apontando para eles. Essa constraint não integra o contrato atual. O CHECK de nível precisa aceitar 4. O trigger stp_trg_register_control não é requisito do log compacto: sua compatibilidade com apenas created_at precisa ser validada pelo mantenedor do banco antes de mantê-lo. Não recriar campos removidos para atender trigger genérico.

O documento 10 passa a ser referência comentada do esquema esperado, não migration executável. A existência das tabelas é premissa fornecida pelo usuário, não validação em conexão real. Se o banco ainda tiver CHECK IN (2,3), trigger incompatível ou campos divergentes, ajuste operacional específico é necessário antes de homologar 4; esta tarefa não executa esse ajuste.

## Retenção e permissões
Não excluir log quando a cópia expirar. Não remover cópia com lease ativo; token expira antes da retenção. Soft delete está removido; retenção/arquivamento físico de log é operação externa autorizada, nunca feita pelo files. Somente quatro índices iniciais: PK id, unique copia_id, arquivo/data e usuário/data. Sem índice de hash ou evento por request.

Credencial do adaptador com acesso estrito a gravar o log e usar sequência, sem SELECT nos cadastros, EXECUTE em fn_decrypt_text ou DDL. UPDATE/upsert pode exigir SELECT apenas nas colunas referenciadas da própria tabela segundo privilégios PostgreSQL; isso não autoriza consultas de aplicação. Tratar requisitos de grants pelo DBA. RLS da pasta não isola automaticamente log; relatórios no Portal têm autorização própria.

## Encerramento
Aguardar operações HTTP, auditoria e manutenção pendentes antes de fechar os recursos de jobs/log. O fim do corpo da resposta não garante que o recibo final já esteja persistido.
