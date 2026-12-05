-- Give each weekly class schedule a stable identifier without adding another table.
-- Existing weekly rows are grouped by their shared class, trainer, capacity, time, and cadence.

BEGIN;
SET LOCAL TIME ZONE 'UTC';

ALTER TABLE public.fitness_classes
    ADD COLUMN IF NOT EXISTS schedule_group_id uuid;

WITH ordered_classes AS (
    SELECT id, trainer_id, class_type_id, room_id, capacity,
        (start_time AT TIME ZONE 'UTC')::time AS start_clock,
        (end_time AT TIME ZONE 'UTC')::time AS end_clock,
        start_time,
        LAG(start_time) OVER (
            PARTITION BY trainer_id, class_type_id, room_id, capacity,
                (start_time AT TIME ZONE 'UTC')::time,
                (end_time AT TIME ZONE 'UTC')::time
            ORDER BY start_time, id
        ) AS previous_start
    FROM public.fitness_classes
    WHERE schedule_group_id IS NULL
), marked_classes AS (
    SELECT *, CASE
        WHEN previous_start IS NULL OR start_time - previous_start > INTERVAL '8 days' THEN 1
        ELSE 0
    END AS starts_group
    FROM ordered_classes
), numbered_classes AS (
    SELECT id, trainer_id, class_type_id, room_id, capacity, start_clock, end_clock,
        SUM(starts_group) OVER (
            PARTITION BY trainer_id, class_type_id, room_id, capacity, start_clock, end_clock
            ORDER BY start_time, id
        ) AS group_number
    FROM marked_classes
), generated_groups AS (
    SELECT trainer_id, class_type_id, room_id, capacity, start_clock, end_clock, group_number,
        gen_random_uuid() AS schedule_group_id
    FROM numbered_classes
    GROUP BY trainer_id, class_type_id, room_id, capacity, start_clock, end_clock, group_number
)
UPDATE public.fitness_classes AS class
SET schedule_group_id = grouped.schedule_group_id
FROM numbered_classes AS numbered
JOIN generated_groups AS grouped USING (trainer_id, class_type_id, room_id, capacity, start_clock, end_clock, group_number)
WHERE class.id = numbered.id;

ALTER TABLE public.fitness_classes
    ALTER COLUMN schedule_group_id SET DEFAULT gen_random_uuid(),
    ALTER COLUMN schedule_group_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fitness_classes_schedule_group
    ON public.fitness_classes (schedule_group_id, start_time);

COMMIT;
