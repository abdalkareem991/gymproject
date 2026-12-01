-- Starter membership plans for a fresh Plus Ultra Gym database.
-- User accounts and credentials are intentionally not seeded.

INSERT INTO public.plans
    (name, description, duration_days, price, currency, class_limit_type, max_classes, is_active)
VALUES
    ('Monthly Starter', 'Full gym access, 4 group fitness classes per month, and digital member portal access.', 30, 30.00, 'JOD', 'MONTHLY', 4, TRUE),
    ('3 Months Bundle', 'Three months of gym access with 12 group fitness classes and priority class reservations.', 90, 60.00, 'JOD', 'TERM', 12, TRUE),
    ('Annual VIP', '365 days of gym access, unlimited group classes, priority reservations, and front-desk support.', 365, 200.00, 'JOD', 'UNLIMITED', NULL, TRUE)
ON CONFLICT (name) DO UPDATE SET
    description = EXCLUDED.description,
    duration_days = EXCLUDED.duration_days,
    price = EXCLUDED.price,
    currency = EXCLUDED.currency,
    class_limit_type = EXCLUDED.class_limit_type,
    max_classes = EXCLUDED.max_classes,
    is_active = EXCLUDED.is_active;
