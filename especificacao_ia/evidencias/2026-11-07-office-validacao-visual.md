# Validação independente de pixels do LibreOffice — 2026-11-07

- Referência `4efc1852029811c3` localizada no Moodle. Falha em prepare_wait, código office_preservation_failed. Containers saudáveis e HTTPS disponível.
- Arquivo real 107169 adquirido pelo conector Nextcloud. Original de 209408 bytes, SHA-256 0c8e6b6e80093f1719617d1ab1c73ae793af17f3ec7a13f8dfcdcf32ea5991d4.
- Reprodução estrita manteve texto e seis páginas, com divergência visual nas páginas 1 e 5. Revisão visual apontou bordas/espaçamento de tabelas.
- Mantenedor solicitou parâmetro separado para desligar apenas comparação visual estrita. DEV com FILES_VALIDATE_GENERATED_FILES=true e FILES_VALIDATE_GENERATED_FILES_VISUAL=false. Imagens files e office-worker reconstruídas e serviços recriados com HTTPS.
- Teste integrado isolado com conector Nextcloud real, JobManager, worker, identificação Apache POI e stream HTTP auditado em backend de teste separado. HTTP 200, attachment, 150528 bytes, proteção presente, 6892 ms. SHA-256 da cópia de teste 91d84391de12052638f416a1f816f8c37a941e34159a6bf3dcf4203e4f30d66a.
- Saída final reaberta via UNO após identificação. Senha correta aceita, incorreta recusada, texto preservado e PortalFilesCopyId presente.
- Quatro testes de regressão passaram. Modo sem pixels mantém verificação de texto e páginas. Modo visual continua calculando hashes dos pixels.
- Worker saudável, PID 15, uma conversão concluída, zero reinícios e fila vazia. Memória observada 110858240 bytes. Não foi teste de estresse.
- Moodle → APISIX → portal-files validado com JWT interno e TLS verificado. UUID inexistente retornou 404 job_not_found, erro cURL zero, conforme esperado.
- Teste de stream isolado. Não foi utilizada sessão autenticada do navegador do mantenedor.
- Sem documentos ou senhas de teste no repositório ou no pacote.
