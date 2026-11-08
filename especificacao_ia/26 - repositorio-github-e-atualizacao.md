# Repositório e atualização do portal-files

## Origem e autenticação

Usar https://github.com/Fundacao-Logosofica-BR/fl-portal-files.git e branch main como defaults de web-server.sh e web-server-install.sh. O ambiente CODE_UPDATE_REPOSITORY_URL pode selecionar a URL SSH equivalente. Credenciais ficam fora do código e dos commits. Neste servidor, Git reescreve somente a URL desse repositório para o alias SSH github-fl-portal-files, com identidade já autorizada no GitHub.

CODE_UPDATE_GITHUB_TOKEN é opcional para HTTPS. Transmitir o cabeçalho por configuração temporária de ambiente do Git, sem incluir o token na URL, argumentos ou configuração persistida do repositório.

## Atualização existente

code-update valida a branch, exige a raiz Git do projeto e, por padrão, árvore limpa. Usa fetch e pull --ff-only, preservando commits e alterações locais. Não executar reset --hard ou clean como forma de atualização. Recusar branch que versione .env, outras configurações .env.*, certificados ou diretórios de segredos. .env.example é o modelo público permitido. Conferir hash do .env antes/depois da atualização.

code-update atualiza fontes e executa a verificação de sintaxe. Aplicar imagens com recreate e conferir ready e office-health. Uma edição local precisa ser publicada por commit ou guardada por stash antes de atualizar. Não configurar CODE_UPDATE_ALLOW_DIRTY=true como rotina operacional.

## Instalação nova

Instalador usa destino vazio e branch main por padrão. Exigir Git, Docker Compose, Node.js e npm. Clonar o repositório correto, criar .env a partir de .env.example e preparar o serviço fl-portal-files. Credenciais, storages e conexão de auditoria devem ser configurados pelo operador antes de iniciar os containers. Flags INSTALL_* permitem testes isolados sem alterar permissões, systemd ou logrotate.

## Publicação e arquivos privados

Versionar fontes, dependências declaradas, scripts, testes e especificações. .env, certificados, chaves, diretórios de segredos, node_modules, caches Python e pacotes gerados de deploy são privados ou artefatos locais. Preservá-los no servidor e em backups protegidos. Revisar o índice Git antes de commit/push, inclusive buscando valores de credenciais vigentes e chaves privadas. O modelo .env.example contém somente placeholders.

## Verificação

Executar python3 scripts/test-git-update.py em fixtures Git locais descartáveis. Cobrir fast-forward, preservação exata do .env, recusa de árvore alterada e recusa de .env versionado na branch remota. Validar também code-update real e instalação em pasta temporária com efeitos operacionais desabilitados.
