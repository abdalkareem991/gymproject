# Database setup

The application uses PostgreSQL and nine application tables.

For a fresh database, run `schema.sql`, then `seed.sql` in the Supabase SQL Editor. If the tables already exist, run `migration_card_receipt.sql` to add the safe card-brand and last-four-digit fields needed by payment receipts.

Card checkout is simulated by the application. It records the selected plan price as paid and activates the membership, but it does not charge a bank card. Only the card brand and last four digits are stored.

Keep connection credentials in the local root `.env` file. Do not commit that file or seed user passwords into the database.
