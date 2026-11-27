# Permissões do código na imagem

O build pode receber arquivos com permissões restritas vindas da pasta montada. O entrypoint executa a aplicação como `node`; código legível apenas por root causa `EACCES` antes do healthcheck, como ocorreu com `src/utils/diagnostics.js`.

Após copiar app/, o Dockerfile normaliza os diretórios src/ e scripts/ para 0755 e seus arquivos para 0644. Também carrega src/server como usuário node durante o build, sem iniciar o servidor, para detectar falhas de leitura e importação antes de publicar a imagem. Não altera permissões de .env, certificados ou volumes de dados.

Aplicar com `./web-server.sh recreate`. Conferir `./web-server.sh health` e `./web-server.sh ready` após a recriação. O Dockerfile e esta especificação devem permanecer iguais na cópia local e no servidor.
