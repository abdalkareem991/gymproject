-- Store only non-sensitive card display details for receipts.
-- Never store the full card number or security code.

ALTER TABLE public.payments
    ADD COLUMN IF NOT EXISTS card_brand varchar(20),
    ADD COLUMN IF NOT EXISTS card_last4 char(4);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'payments_card_last4_format_check'
          AND conrelid = 'public.payments'::regclass
    ) THEN
        ALTER TABLE public.payments
            ADD CONSTRAINT payments_card_last4_format_check
            CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$');
    END IF;
END;
$$;
