# PDF e motivo de preservação — implantação futura

Pacote complementar ao portal-files existente. Não inclui .env, credenciais, certificados ou volumes. O pacote cumulativo do Moodle está na stack Moodle em deploy/2026-10-30-usuario-arquivo-senha/alteracoes.tar.gz.

1. Aplicar os scripts SQL anteriores e portal_files_07_motivo_preservacao_pdf.sql no banco do log, antes da imagem nova. O SQL equivalente está em especificacao_ia/23 - motivo-preservacao-pdf.sql. Não repetir CREATE TABLE em tabela existente. O novo campo é nullable, com CHECK dos três motivos. Não há backfill por inferência.
2. Aplicar os arquivos Moodle revisados e recarregar seu PHP/OPcache conforme o procedimento da stack.
3. Aplicar este código portal-files sobre a versão existente, preservando configuração e volumes. Conferir manifest.json e SHA256SUMS.
4. Executar ./web-server.sh recreate, ./web-server.sh health e ./web-server.sh ready. Maven empacota PDFBox 3.0.8 no helper Java; nenhuma dependência PHP/Python nova é necessária.
5. Homologar PDFs reais: níveis 2/3/4, senha correta/incorreta, assinados/protegidos intactos, inválidos bloqueados com TXT, Range e consulta por hash com ocorrências.

A presença de assinatura é detectada sem validar certificado. Assinados/protegidos são preservados byte a byte mesmo em níveis 3/4, conforme política aprovada. Inspeção inconclusiva nunca libera o original. O PDF exige senha de até 127 bytes UTF-8; valores maiores são recusados, sem truncamento silencioso. Encerramento aguarda auditoria pós-resposta.

Reversão de código/imagem pode manter a coluna adicional no banco, pois ela é nullable e compatível com a versão anterior. Não remover histórico nem volumes.
