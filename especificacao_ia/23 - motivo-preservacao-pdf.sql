-- Executar antes de ativar a imagem do portal-files com suporte PDF.
BEGIN;
ALTER TABLE sch_log.tb_arquivo_log
    ADD COLUMN IF NOT EXISTS arquivo_original_motivo_preservacao text;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='sch_log.tb_arquivo_log'::regclass
                   AND conname='ck_tb_arquivo_log_motivo_preservacao') THEN
        ALTER TABLE sch_log.tb_arquivo_log ADD CONSTRAINT ck_tb_arquivo_log_motivo_preservacao
            CHECK (arquivo_original_motivo_preservacao IS NULL OR arquivo_original_motivo_preservacao IN
                ('assinatura_preexistente','protecao_preexistente','inspecao_inconclusiva'));
    END IF;
END $$;
COMMENT ON COLUMN sch_log.tb_arquivo_log.arquivo_original_motivo_preservacao IS
    'Motivo detectado pelo worker: assinatura_preexistente, protecao_preexistente ou inspecao_inconclusiva. NULL significa não registrado ou sem motivo. Não substitui arquivo_original_protegido. Inspeção inconclusiva bloqueia o original e entrega somente aviso TXT, com situação inconclusivo.';
COMMIT;
