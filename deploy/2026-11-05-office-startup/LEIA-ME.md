# Worker LibreOffice — fonte final

Pacote cumulativo da integração Office com correção de startup. Não contém .env, credenciais, certificados, volumes ou documentos reais.

Preservar configurações privadas e revisar chaves de office-worker/env.defaults. Não sobrescrever valores existentes sem revisão. Para corrigir uma instalação que já possui a integração, aplicar fontes e executar docker compose build office-worker e docker compose up -d --no-build --no-deps office-worker. Para primeira implantação, construir também a imagem files e aplicar a composição HTTPS existente. Nenhum SQL novo nesta entrega.

Conferir ./web-server.sh health, ready e office-health. Perfil deve usar HOME/profile, com permissões 0700 aplicadas pelo UID 1000, HOME/XDG preservados após gosu e SAL_USE_VCLPLUGIN=svp. Consultar especificacao_ia/25 - worker-libreoffice-isolado.md e suas evidências. Limites de API, worker e Moodle devem ser revisados conjuntamente ao ampliar tamanhos/prazos.
