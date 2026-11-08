# PDF e motivo da preservação do original

## Fluxo
PDF é processado no worker com Apache PDFBox 3.0.8, empacotado no helper Java existente. Não há conversão, rasterização nem reimportação de páginas. Nível 1 continua stream do original. Nível 2 inclui PortalFilesCopyId no DocumentInfo; níveis 3/4 incluem o identificador e aplicam proteção AES-256 com a senha autorizada. A senha de abertura PDF tem limite técnico de 127 bytes UTF-8; valores maiores são recusados sem truncamento silencioso. Senha trafega somente pelo stdin/IPC privado, nunca por argv, JWT, log ou arquivo de estado.

A inspeção é estrita. Detectar assinatura não valida sua autenticidade. PDF com assinatura ou proteção preexistente é copiado byte a byte, sem incluir identificador e sem aplicar senha do Portal, no nível efetivo 2, inclusive se solicitado 3/4. Essa exceção para assinados foi aprovada pelo mantenedor. Se ambos forem detectáveis, motivo principal é assinatura e o booleano continua indicando proteção. Se a abertura exigir senha desconhecida, preserva-se por proteção sem afirmar ausência de assinatura.

Inspeção inconclusiva bloqueia o original e envia aviso-protecao-arquivo.txt via stream, indicando que o original não foi entregue. Falha de infraestrutura/limite do worker nunca libera original como fallback. Ausência de senha configurada mantém o fallback Unidade e aviso TXT já definidos. Uma credencial apenas perdida após reinício continua awaiting_password, não vira aviso de configuração.

## Log
Mantém arquivo_original_protegido (true/false/NULL) e acrescenta arquivo_original_motivo_preservacao (text nullable), com valores permitidos assinatura_preexistente, protecao_preexistente e inspecao_inconclusiva. NULL não permite inferir motivo. Job e adaptadores PostgreSQL/arquivo propagam esses campos; o motivo faz parte da identidade idempotente. DOCX e demais Office com senha preexistente registram protecao_preexistente e conservam seu processamento atual.

Para documento preservado, hash original e hash entregue são iguais. Nenhum snapshot de senha do Portal é criado. A tentativa de inspeção inconclusiva registra hash original do PDF, hash final do TXT e situação inconclusivo, sem concluido_em. Isso não comprova entrega do documento. Aviso por falta de senha continua sem log de entrega documental. HEAD não cria registro.

## Consulta administrativa
O navegador calcula SHA-256 localmente para PDF e consulta o serviço; não envia o binário, não exige senha e não precisa interpretar metadados protegidos. A propriedade interna existe nos PDFs transformados. Para preservados, vários downloads podem ter o mesmo hash: apresentar seleção dos até 100 registros mais recentes, sem atribuir destinatário exclusivo pelo hash. Com identificador, permitir consulta do registro autorizado mesmo com hash divergente e sinalizar possível modificação. Somente a correspondência do hash confirma integridade; sem identificador, manter busca exata por hash. A tentativa bloqueada pode ser encontrada pelo hash original somente quando o motivo for inspecao_inconclusiva. Manter escopo por Unidade e autorização de administrador, inclusive na lista de ocorrências. Senhas continuam exclusivamente do snapshot correto de cada cópia.

## Implantação e validação
Aplicar portal_files_07_motivo_preservacao_pdf.sql antes de ativar a imagem nova. Não há migration automática ou backfill por dedução. Manter scripts e especificações equivalentes sincronizados, sem repetir CREATE TABLE em tabela existente. Validar PDFs 2/3/4, identificação, abertura com senha correta e recusa da incorreta, preservação visual/estrutural, assinados, protegidos inclusive com abertura sem senha, inspeção inválida, ausência de senhas, retomada, Range, hash, log e consulta com múltiplas ocorrências. Manter regressões Office.

## Contrato de execução e encerramento
A API aceita filename .pdf com MIME application/pdf. original_preservation_reason, source_encrypted e password_notice são saídas do worker autenticado, nunca parâmetros livres do navegador. O motivo público usa os mesmos códigos do campo SQL arquivo_original_motivo_preservacao. Antes de publicar PDF preservado, conferir SHA-256 de saída igual ao hash original adquirido. A decodificação dos streams de página é explícita: não aceitar descarte silencioso de stream inválido. Caches temporários Java ficam no diretório privado do job, removido pelo coordenador também em falhas.

O encerramento aguarda as operações pendentes de auditoria e manutenção após fechar as conexões HTTP; somente então fecha o coordenador e o adaptador de log. Bytes já enviados não significam que a gravação final já terminou.
