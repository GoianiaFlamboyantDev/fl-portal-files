# Comparação visual independente

Aplicar patch.tar.gz na raiz do portal-files, preservando a configuração de destino. O .env.example documenta o novo parâmetro, default true.

Para validar conteúdo sem comparação estrita de pixels, configurar

```dotenv
FILES_VALIDATE_GENERATED_FILES=true
FILES_VALIDATE_GENERATED_FILES_VISUAL=false
```

Reconstruir e aplicar em janela de manutenção

```sh
docker compose -f docker-compose.yml -f docker-compose.https.yml build files office-worker
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --no-build files office-worker
docker compose exec -T --user 1000:1000 office-worker python3 - < scripts/test-office-validation.py
./web-server.sh ready
./web-server.sh office-health
```

Texto, páginas, fórmulas de XLS, senha e integridade continuam verificados com validação geral ativa. Formatação e imagens não são comparadas com visual=false. Sem migração SQL, credenciais ou documentos reais neste pacote.
