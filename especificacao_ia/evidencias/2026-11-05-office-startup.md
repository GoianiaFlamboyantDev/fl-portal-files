# Inicialização do worker — 2026-11-05

Causas confirmadas: chmod executado como root depois de chown para UID 1000 sem CAP_FOWNER; gosu redefinindo HOME para / quando UID não consta de passwd; perfil UNO fixado em /tmp/office-home apesar do novo HOME; SAL_USE_VCLPLUGIN=gen exigindo X11 (Can't open display em teste isolado).

Correções: chmod como proprietário, HOME/XDG explícitos após gosu, perfil em HOME/profile e backend svp no Dockerfile/Compose. Mantidos os ajustes de recursos do mantenedor: 512 MiB, total RAM+swap 1 GiB, 0,5 CPU. Os demais ajustes de sandbox/oom_score_adj do mantenedor não foram revertidos nesta correção.

Verificado na imagem final: Docker health healthy; API health/ready; conexão UNO; duas conversões DOC sintéticas com senha e comparação renderizada ligadas. Ambas concluídas com o mesmo PID 15 e sem reinícios. Durações aproximadas 1,42 e 1,46 segundos. Dados completos no JSON adjacente. Este teste não substitui ensaio de carga de arquivos grandes.

Limites efetivos conferidos: API e worker continuam com entrada 64 MiB, saída 128 MiB e processamento máximo 180 s; API limita pedido legado a 210 s. Os defaults 400 MiB/450 MiB/300 s nos comentários/Compose não prevalecem sobre as variáveis já definidas.

Backup anterior à correção: /var/backups/fl-portal-files/office-startup-20261105-081818/antes.tar.gz. API principal não foi reconstruída/reiniciada nesta correção; apenas o serviço office-worker.
