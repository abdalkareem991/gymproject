-- Create the Plus Ultra Gym PostgreSQL schema for a fresh Supabase database.
-- Run this file only when the public application schema is empty.

BEGIN;

CREATE SEQUENCE IF NOT EXISTS public.member_code_seq
    AS bigint
    START WITH 1
    INCREMENT BY 1
    MINVALUE 1
    NO CYCLE;

CREATE TABLE IF NOT EXISTS public.users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_code varchar(30) NOT NULL UNIQUE
        DEFAULT ('PU-' || lpad(nextval('public.member_code_seq')::text, 6, '0')),
    full_name varchar(150) NOT NULL,
    email varchar(254) NOT NULL UNIQUE,
    phone varchar(32) UNIQUE,
    password_hash varchar(255) NOT NULL,
    role varchar(10) NOT NULL DEFAULT 'MEMBER'
        CHECK (role IN ('ADMIN', 'STAFF', 'TRAINER', 'MEMBER')),
    status varchar(10) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'DISABLED')),
    specialty varchar(150),
    bio text,
    photo_url varchar(500),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER SEQUENCE public.member_code_seq OWNED BY public.users.member_code;

CREATE TABLE IF NOT EXISTS public.plans (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(120) NOT NULL UNIQUE,
    description text,
    duration_days integer NOT NULL CHECK (duration_days > 0),
    price numeric(10, 2) NOT NULL CHECK (price >= 0),
    currency varchar(3) NOT NULL DEFAULT 'JOD' CHECK (currency ~ '^[A-Z]{3}$'),
    class_limit_type varchar(20) NOT NULL DEFAULT 'UNLIMITED'
        CHECK (class_limit_type IN ('MONTHLY', 'TERM', 'UNLIMITED')),
    max_classes integer CHECK (max_classes IS NULL OR max_classes >= 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.rooms (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    max_capacity integer NOT NULL DEFAULT 20 CHECK (max_capacity > 0)
);

CREATE TABLE IF NOT EXISTS public.class_types (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    difficulty varchar(30)
);

CREATE TABLE IF NOT EXISTS public.memberships (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    plan_id bigint NOT NULL REFERENCES public.plans(id) ON DELETE RESTRICT,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status varchar(12) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'ACTIVE', 'EXPIRING', 'EXPIRED', 'CANCELLED')),
    payment_status varchar(12) NOT NULL DEFAULT 'UNPAID'
        CHECK (payment_status IN ('UNPAID', 'PAID', 'FAILED', 'REFUNDED')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS public.payments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    membership_id bigint REFERENCES public.memberships(id) ON DELETE SET NULL,
    amount numeric NOT NULL CHECK (amount >= 0),
    currency varchar(3) NOT NULL DEFAULT 'JOD' CHECK (currency ~ '^[A-Z]{3}$'),
    payment_method varchar(20) NOT NULL DEFAULT 'CASH'
        CHECK (payment_method IN ('CASH', 'TRANSFER', 'CARD', 'OTHER')),
    payment_type varchar(20) NOT NULL DEFAULT 'SUBSCRIPTION'
        CHECK (payment_type IN ('SUBSCRIPTION', 'RENEWAL')),
    payment_status varchar(20) NOT NULL DEFAULT 'PAID'
        CHECK (payment_status IN ('PENDING', 'PAID', 'FAILED', 'REFUNDED')),
    transaction_ref varchar(150) UNIQUE,
    notes text,
    paid_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    card_brand varchar(20)
        CHECK (card_brand IS NULL OR card_brand IN ('VISA', 'MASTERCARD', 'DISCOVER', 'CARD')),
    card_last4 char(4)
        CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$')
);

CREATE TABLE IF NOT EXISTS public.fitness_classes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    trainer_id bigint NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    class_type_id bigint NOT NULL REFERENCES public.class_types(id) ON DELETE RESTRICT,
    room_id bigint NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
    start_time timestamptz NOT NULL,
    end_time timestamptz NOT NULL,
    capacity integer NOT NULL CHECK (capacity > 0),
    status varchar(12) NOT NULL DEFAULT 'SCHEDULED'
        CHECK (status IN ('SCHEDULED', 'CANCELLED', 'COMPLETED')),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    schedule_group_id uuid NOT NULL DEFAULT gen_random_uuid(),
    CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS public.class_bookings (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    class_id bigint NOT NULL REFERENCES public.fitness_classes(id) ON DELETE CASCADE,
    status varchar(12) NOT NULL DEFAULT 'CONFIRMED'
        CHECK (status IN ('CONFIRMED', 'CANCELLED', 'ATTENDED', 'NO_SHOW')),
    booked_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (class_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.attendance_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    membership_id bigint REFERENCES public.memberships(id) ON DELETE SET NULL,
    recorded_by bigint REFERENCES public.users(id) ON DELETE SET NULL,
    check_in_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    check_out_at timestamptz,
    entry_method varchar(30) NOT NULL DEFAULT 'STAFF_MANUAL',
    CHECK (check_out_at IS NULL OR check_out_at >= check_in_at)
);

CREATE INDEX IF NOT EXISTS idx_users_role_status
    ON public.users (role, status);
CREATE INDEX IF NOT EXISTS idx_memberships_dates
    ON public.memberships (start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_memberships_plan_id
    ON public.memberships (plan_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user_status
    ON public.memberships (user_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_memberships_one_pending_per_user
    ON public.memberships (user_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_payments_membership_id
    ON public.payments (membership_id);
CREATE INDEX IF NOT EXISTS idx_payments_status
    ON public.payments (payment_status);
CREATE INDEX IF NOT EXISTS idx_payments_user_paid_at
    ON public.payments (user_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_recorded_by
    ON public.attendance_logs (recorded_by);
CREATE INDEX IF NOT EXISTS idx_attendance_user_checkin
    ON public.attendance_logs (user_id, check_in_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_open_visits
    ON public.attendance_logs (user_id) WHERE check_out_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_fitness_classes_trainer_time
    ON public.fitness_classes (trainer_id, start_time);
CREATE INDEX IF NOT EXISTS idx_fitness_classes_room_time
    ON public.fitness_classes (room_id, start_time);
CREATE INDEX IF NOT EXISTS idx_fitness_classes_status_time
    ON public.fitness_classes (status, start_time);
CREATE INDEX IF NOT EXISTS idx_fitness_classes_schedule_group
    ON public.fitness_classes (schedule_group_id, start_time);
CREATE INDEX IF NOT EXISTS idx_class_bookings_user_status
    ON public.class_bookings (user_id, status);

INSERT INTO public.plans
    (name, description, duration_days, price, currency, class_limit_type, max_classes)
VALUES
    ('Monthly Starter', 'Full Gym Floor & Equipment Access; Instant Gate Check-In via Member ID; 4 Group Fitness Classes / Month; 24/7 Digital Member Portal.', 30, 30.00, 'JOD', 'MONTHLY', 4),
    ('3 Months Bundle', 'Pay for 2 Months & Get 1 Month Free (Save 30 JOD); Unlimited Gym Floor Access; 12 Group Fitness Classes Included; Priority Class Seat Reservation.', 90, 60.00, 'JOD', 'TERM', 12),
    ('Annual VIP', '365 Days Unlimited Gym Access; Unlimited Group Classes (CrossFit, HIIT, Boxing, Yoga); Top-Priority Seat Booking; Dedicated Front-Desk Support.', 365, 200.00, 'JOD', 'UNLIMITED', NULL)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.rooms (name, max_capacity)
VALUES ('Main Gym', 500)
ON CONFLICT (name) DO NOTHING;

COMMIT;
