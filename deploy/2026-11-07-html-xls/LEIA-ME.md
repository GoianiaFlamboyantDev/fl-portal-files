# HTML com extensão XLS

Aplicar portal-files-source.tar.gz na raiz do portal-files e moodle-source.tar.gz na raiz do repositório fl-portal. Preservar configurações de cada ambiente. Sem SQL ou credenciais no pacote.

Reconstruir e aplicar primeiro worker e depois API

```sh
docker compose -f docker-compose.yml -f docker-compose.https.yml build files office-worker
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --no-build --no-deps office-worker
./web-server.sh office-health
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --no-build --no-deps files
./web-server.sh ready
docker compose exec -T --user 1000:1000 office-worker python3 - < scripts/test-office-validation.py
```

Nível 1 entrega original. Nível 2 normaliza e identifica sem senha nova. Níveis 3/4 normalizam, protegem e identificam com as políticas existentes. Reutiliza instância/fila/limites do worker. Controles/eventos não são obrigatórios. HTML passa por cópia sanitizada de importação; scripts/recursos ativos são recusados. A importação pode ajustar apresentação/interpretação do HTML. Na consulta administrativa, HTML original usa hash; cópias convertidas usam ID e hash.
