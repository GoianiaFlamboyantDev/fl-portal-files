# Worker LibreOffice isolado

## Contrato
O serviço `office-worker` mantém uma única instância residente de LibreOffice para DOC, XLS e PPT. A fila é sequencial, inclusive quando chegam pedidos paralelos. O processo Python iniciado por CMD supervisiona a instância e cada tarefa UNO. Não iniciar LibreOffice por documento. Reiniciar somente em falha, perda de conexão, timeout ou OOM.

Nível 1 permanece stream original. Nível 2 usa identificação pontual POI/POIFS/HPSF, sem LibreOffice. Originais já protegidos também usam identificação pontual e entrega efetiva 2, preservando senha. Apenas formatos binários habilitados, sem proteção prévia, nos níveis 3/4 chamam LibreOffice. OOXML e PDF mantêm seus mecanismos existentes.

Esta é a exceção explícita à proibição de reconstrução da diretiva DIR-005: aplicar senha binária exige regravação no mesmo formato. Não converter silenciosamente DOC/XLS/PPT para OOXML. Preservação não comprovada impede publicação quando a validação adicional está habilitada. Macros, assinaturas e objetos incorporados fora do perfil validado são recusados neste caminho; não removê-los silenciosamente.

## Comunicação e segurança
O portal-files copia a entrada para diretório UUID privado em volume `office-exchange`. Chama HTTP sobre Unix socket, com permissões 0600 e usuário 1000. Não há porta pública, TCP entre containers ou rede no worker. Somente os dois serviços montam esse volume; o worker não monta o volume de estado/cópias do portal-files nem os storages originais.

Senhas transitam em memória pelo socket e stdin do processo UNO; não gravar em arquivo, argv, manifesto ou log. A API de conversão aceita somente UUID, extensão admitida, hash, senha, prazo e booleano de validação. Cada saída é temporária e só passa a `output` após verificações. O files confere tamanho/hash, acrescenta PortalFilesCopyId via HPSF e só então publica no fluxo existente. Limpar temporários após sucesso/falha. Não executar macros, atualizações de links ou interações do documento.

## Configuração
Variáveis documentadas em `.env.example` e `office-worker/env.defaults`:
- `FILES_OFFICE_ENABLED`: habilita chamadas pelo portal-files.
- `FILES_OFFICE_FORMATS`: lista habilitada de `doc,xls,ppt`. Suporte a abrir/salvar não garante que o filtro suporte senha; saída não protegida é recusada.
- `FILES_VALIDATE_GENERATED_FILES=true`: habilita comparação adicional de texto e de todas as páginas rasterizadas a 60 DPI antes/depois. `false` dispensa somente essa comparação e reduz custo/garantia de preservação. Integridade, assinatura de entrada, identificação, limite de tamanho, criptografia detectada e reabertura com senha correta/recusa de senha incorreta continuam obrigatórias. Este parâmetro não desliga as invariantes dos processadores OOXML/PDF já existentes.
- Tempo de processamento em segundos: `min(maximo, max(minimo, ceil(base + MiB * adicional)))`, defaults base 30, adicional 3, mínimo 45, máximo 180.
- `FILES_OFFICE_QUEUE_TIMEOUT_SECONDS=60`; fila interna capacidade 5. Expirar fila não inicia a tarefa. Tarefa em execução tem watchdog independente e limite absoluto, mesmo se o cliente desconectar.
- `FILES_OFFICE_MAX_VALIDATION_PAGES=100`: teto da validação renderizada.

O prazo do cliente e dos proxies deve comportar aquisição, fila, processamento e verificação. O Moodle continua com seu limite de preparação; aumentar apenas o prazo interno não aumenta o prazo externo. Não publicar saída após erro nem entregar original desprotegido para contornar timeout.

## Docker e Debian
Perfil de referência: `cpus: 0.5`, `mem_limit: 350m`, `memswap_limit: 1g`; limites parametrizados para ampliação planejada. O Compose e o .env podem definir outro teto na implantação; conferir sempre os valores efetivos no Docker. Docker interpreta 350m como 350 MiB. `memswap_limit` é RAM + swap: com esses defaults, swap potencial adicional de aproximadamente 674 MiB, sujeito à disponibilidade do host. Swap deve estar ativa no Debian e contabilização/cgroup disponíveis. O limite não reserva memória nem garante que todo documento caiba; documentos grandes podem falhar de forma controlada. Não desativar OOM killer.

Worker sem rede, rootfs somente leitura, tmpfs limitada, processos limitados, capabilities mínimas para inicializar volume e depois usuário não privilegiado. `init: true` recolhe processos; `restart: unless-stopped` recupera término do supervisor. Supervisor mata grupo do conversor e da instância travada. Falhas de validação esperadas não precisam reiniciar a instância saudável.

Preparações legadas e demais formatos têm lanes independentes na API, para que espera/travamento do LibreOffice não impeça novas preparações OOXML/PDF ou streams existentes. Há apenas um coordenador por volume de estado.

## Aceite
1. Provar senha exigida, senha correta aceita e incorreta recusada; confirmar manualmente no Microsoft Word desktop/mobile com saída de teste.
2. Executar 50 conversões reais consecutivas. Medir `memory.current`, `memory.peak`, swap e `memory.events`, sem OOM e sem ultrapassar limite físico configurado.
3. Disparar 5 pedidos simultâneos, comprovar fila sequencial e sucesso, mantendo o PID da instância quando saudável.
4. Testar timeout/recuperação, independência da API, parâmetro de validação true/false e nível 2 sem uso do worker.
5. Evidências e pendências reais ficam em `especificacao_ia/evidencias`, sem senhas pessoais ou documentos de usuários no repositório.

## Senha binária
O perfil de escrita Standard97 do LibreOffice admite até 15 unidades UTF-16 de senha. Recusar acima do limite (`office_password_too_long`), sem truncar, trocar ou derivar senha silenciosamente. Esse limite não altera o cadastro geral de senhas nem a preservação de originais previamente protegidos. A proteção legada não é equivalente ao perfil Agile/AES de OOXML.

## Perfil atualmente admitido
`FILES_OFFICE_FORMATS=doc,xls`. O código reconhece PPT para extensão futura, mas o filtro disponível não produziu senha de abertura e sua nova proteção permanece desabilitada. Nunca simular sucesso com senha de edição.

Quando `FILES_VALIDATE_GENERATED_FILES_VISUAL=true`, a validação visual é estrita e divergência de pixels em qualquer página reprova, mesmo com texto idêntico. Com `false`, não renderizar pixels nem compará-los. Manter comparação de texto e quantidade de páginas, teto de páginas e verificação de fórmulas/conteúdo de XLS quando a validação geral estiver ativa. Ela compara o conteúdo importado pelo LibreOffice com a saída reaberta; não substitui homologação de importação/fidelidade no Microsoft Office. Com a validação ligada, XLS também compara fórmulas/conteúdo de células, nomes e visibilidade de todas as abas, inclusive ocultas, com teto de 100 mil células utilizadas. Não recalcular por intenção do serviço; o mecanismo de importação pode recalcular e a divergência deve ser detectada quando aplicável.

Trocar `FILES_VALIDATE_GENERATED_FILES` no `.env` e recriar somente o serviço `files` para carregar a configuração; não precisa reiniciar LibreOffice por essa alteração. `./web-server.sh office-health`, `office-logs` e `office-restart` operam somente o worker. `/ready` da API não deve cair por indisponibilidade exclusiva do worker; erros de legado são isolados.

`FILES_OFFICE_TOTAL_TIMEOUT_SECONDS=210` limita o pedido legado desde sua criação, incluindo a fila do portal-files. A aquisição e a preparação respeitam o orçamento restante. O prazo padrão fica abaixo da espera de 240 s do Moodle; não aumentar isoladamente sem revisar o gateway. Alterações no parâmetro de validação só afetam novas preparações; cópias prontas não são reprocessadas.

## Repetição dos testes
Em DEV sem conversões em andamento, gerar fixtures sintéticas:
```sh
docker compose exec -T --user 1000:1000 office-worker python3 - < scripts/office-test-fixtures.py
```
Executar `scripts/validate-office-worker.py` como operador com acesso ao Docker, passando `--source` com o caminho host da fixture no volume. Defaults: 50 sequenciais + 5 paralelas; o script registra imagem, PID, intervalos, memória de pico do cgroup, swap e eventos OOM. Para implantação ampliada, passar `--expected-memory-mib`, `--expected-memswap-mib`, `--expected-cpus`; `FILES_OFFICE_CONTAINER` permite nome de projeto diferente. Não incluir documentos reais ou senhas pessoais nas evidências versionadas.

## Inicialização, permissões e perfil
O entrypoint cria os diretórios e ajusta sua propriedade como root; depois troca para UID/GID 1000 e aplica chmod 0700 como proprietário. Não executar chmod como root depois de chown para outro UID em um container sem CAP_FOWNER. Não percorrer recursivamente os arquivos de conversão apenas para inicializar o worker.

Preservar explicitamente HOME, XDG_CONFIG_HOME e XDG_CACHE_HOME através de `gosu ... env ...`: um UID numérico ausente de /etc/passwd pode fazer gosu redefinir HOME para `/`. O perfil UNO deve ser `HOME/profile`, no filesystem gravável dedicado, e a checagem de saúde deve usar o mesmo usuário do socket.

Usar `SAL_USE_VCLPLUGIN=svp` no modo sem interface. O backend `gen` exige X11 e pode falhar com Can't open display mesmo com --headless. Manter consistência entre o default da imagem e o ambiente do Compose.

O tamanho do tmpfs é um teto de armazenamento, não RAM reservada nem RAM adicional. Os limites reais do serviço vêm dos valores efetivos de .env/Compose; comentários ou defaults ${VAR:-valor} não substituem variável já definida. Aumentar apenas defaults de entrada/saída/prazo do worker não altera os limites da API e do Moodle.

## Controle separado da comparação visual

- `FILES_VALIDATE_GENERATED_FILES=true` habilita a validação adicional de conteúdo.
- `FILES_VALIDATE_GENERATED_FILES_VISUAL=true` acrescenta comparação estrita dos pixels das páginas. O default é true. Com false, continuam obrigatórias a igualdade do texto e da quantidade de páginas, além das fórmulas/células no XLS. Diferenças de formatação ou imagens não são avaliadas nessa modalidade.
- A API envia `validateVisual` como booleano em cada conversão. O worker assume true quando o campo estiver ausente, para compatibilidade com clientes anteriores, e rejeita tipos inválidos.
- Com a validação geral desativada, a opção visual não produz efeito. Senha exigida, aceitação da senha correta, recusa de senha incorreta, identificação e integridade da saída continuam obrigatórias em todas as modalidades.
- Alterar os parâmetros no `.env` e recriar `files` carrega a nova configuração para as próximas conversões. Atualizações de código exigem reconstruir as imagens correspondentes.

## HTML com extensão XLS

Identificar pelo conteúdo, com HTML completo em UTF-8 ou UTF-16 com BOM. Não classificar todo XLS não OLE como HTML. Nível 1 entrega o original. Nos níveis 2/3/4, importar explicitamente no Calc com filtro HTML (StarCalc) e salvar XLS binário antes de inserir PortalFilesCopyId. A normalização também usa a fila/instância residente no nível 2. Nível 2 sai sem senha nova; níveis 3/4 seguem senha, fallback e aviso existentes.

O protocolo privado recebe sourceFormat (ole/html) e level (2/3/4), com defaults ole/3 para clientes anteriores. Somente HTML/XLS admite nível 2 no worker. Conferir hash, limites e tipos dos parâmetros. Macros desabilitadas e rede isolada. Remover atributos de eventos e hyperlinks executáveis na cópia de importação. Rejeitar scripts, frames, objetos, refresh e referências de recursos; nunca importar recursos locais ou remotos indicados pelo documento.

Normalizar primeiro para XLS sem senha, conferindo fórmulas, valores, nomes e visibilidade das abas contra a planilha importada. Usar esse XLS normalizado como referência para as validações de proteção e texto/páginas/pixels subsequentes. Opções explícitas de importação HTML evitam diálogos no modo headless. Validação de texto/páginas e pixels segue os parâmetros existentes. Importação pode alterar interpretação/formatação do HTML, por isso homologar números, datas, zeros iniciais e elementos de formulário. O original permanece no storage. Log mantém hash original e hash da cópia normalizada, permitindo a consulta administrativa existente.

Para XLS com comparação visual desligada, normalizar somente espaços/quebras de linha do texto extraído do PDF antes de comparar. Valores e fórmulas das células continuam comparados integralmente, inclusive espaços significativos; texto, quantidade de páginas e conteúdo diferente continuam reprovando. A comparação estrita de pixels não usa essa normalização.

HTML simples, sem controles de formulário ou eventos, é aceito pelo mesmo fluxo. Esses elementos não são requisitos de importação.
