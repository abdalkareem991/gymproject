# Plus Ultra Gym database

`schema.sql` creates the application's nine PostgreSQL tables for a fresh Supabase database, adds the indexes required by common API queries, and inserts the three membership plans and the default `Main Gym` room. It does not create additional application tables.

## Fresh database setup

1. Open the Supabase SQL Editor for the intended project.
2. Review `schema.sql`, then run its complete contents once against an empty `public` schema.
3. Register or create an account, then promote the intended administrator account by setting its `users.role` to `ADMIN` in the Supabase Table Editor or with a carefully targeted SQL update.
4. Keep database credentials in the local `.env` file. Never commit that file.

The attached Supabase schema dump was a context snapshot, not an executable setup script. The project schema includes the missing `member_code_seq`, corrects `payments.card_last4` to four characters, and adds the unique booking constraint the booking API expects. Bank transfers are stored as `TRANSFER`; the PHP API maps that value to and from the UI label `BANK_TRANSFER`.

Class capacity is checked by the scheduling API against `rooms.max_capacity`. The schema also includes `schedule_group_id` for recurring class series. The application records only card brand and the last four card digits; it does not store full card numbers or security codes.

The schema script is safe to rerun after a successful initial setup for its tables, indexes, room, and plan seeds. `ON CONFLICT DO NOTHING` preserves any existing plan edits. It is designed for a fresh database; it does not alter/repair incompatible pre-existing tables.
