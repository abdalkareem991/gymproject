<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
$user = trainer_user();
$method = $_SERVER['REQUEST_METHOD'] ?? '';

if ($method === 'GET') {
    try {
        $where = $user['role'] === 'TRAINER' ? 'WHERE c.trainer_id = :trainer_id' : '';
        $query = db()->prepare(
            "SELECT c.id, c.schedule_group_id, c.trainer_id, ct.name AS title, NULL::text AS description, ct.name AS class_type, c.start_time AS starts_at, c.end_time AS ends_at, "
            . "c.capacity, CASE WHEN c.status = 'SCHEDULED' AND c.end_time <= CURRENT_TIMESTAMP THEN 'COMPLETED' ELSE c.status END AS status, SPLIT_PART(t.full_name, ' ', 1) AS trainer_first_name, "
            . 'BTRIM(SUBSTRING(t.full_name FROM CHAR_LENGTH(SPLIT_PART(t.full_name, \' \', 1)) + 1)) AS trainer_last_name, '
            . 'COUNT(DISTINCT CASE WHEN b.status <> \'CANCELLED\' THEN b.id END) AS booked_count '
            . 'FROM fitness_classes c JOIN users t ON t.id = c.trainer_id '
            . 'JOIN class_types ct ON ct.id = c.class_type_id '
            . 'LEFT JOIN class_bookings b ON b.class_id = c.id ' . $where . ' '
            . 'GROUP BY c.id, c.trainer_id, c.start_time, c.end_time, ct.name, '
            . 'c.capacity, c.status, t.full_name '
            . 'ORDER BY CASE WHEN c.status = \'SCHEDULED\' AND c.start_time >= CURRENT_TIMESTAMP THEN 0 ELSE 1 END, c.start_time ASC LIMIT 2000'
        );
        if ($user['role'] === 'TRAINER') {
            $query->execute(['trainer_id' => $user['id']]);
        } else {
            $query->execute();
        }
        $classes = $query->fetchAll();
        foreach ($classes as &$class) {
            $class['id'] = (int) $class['id'];
            $class['trainer_id'] = (int) $class['trainer_id'];
            $class['capacity'] = (int) $class['capacity'];
            $class['booked_count'] = (int) $class['booked_count'];
        }
        unset($class);

        json_success(['classes' => $classes]);
    } catch (Throwable $exception) {
        error_log('Trainer class schedule lookup failed: ' . $exception->getMessage());
        json_error('The trainer schedule is temporarily unavailable.', 500);
    }
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    json_error('Method not allowed.', 405);
}

auth_require_csrf();
$input = auth_json_input();
$title = trim((string) ($input['title'] ?? ''));
$capacity = filter_var($input['capacity'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 500]]);
if ($title === '' || mb_strlen($title) > 100) {
    json_error('Enter a class title up to 100 characters.', 422);
}
if ($capacity === false) {
    json_error('Capacity must be between 1 and 500.', 422);
}
$weekdays = $input['weekdays'] ?? null;
if (!is_array($weekdays) || count($weekdays) < 1 || count($weekdays) > 7) {
    json_error('Choose at least one weekday for the weekly schedule.', 422);
}
$selectedWeekdays = [];
foreach ($weekdays as $weekday) {
    $dayNumber = filter_var($weekday, FILTER_VALIDATE_INT);
    if ($dayNumber === false || $dayNumber < 1 || $dayNumber > 7) {
        json_error('Choose valid weekdays for the weekly schedule.', 422);
    }
    $selectedWeekdays[$dayNumber] = true;
}
$startDateValue = $input['start_date'] ?? null;
$repeatUntilValue = $input['repeat_until'] ?? null;
$ammanTimezone = new DateTimeZone('Asia/Amman');
if (!parse_utc_date($startDateValue) || !parse_utc_date($repeatUntilValue)) {
    json_error('Choose a valid first date and repeat-until date.', 422);
}
$startDate = DateTimeImmutable::createFromFormat('!Y-m-d', $startDateValue, $ammanTimezone);
$repeatUntil = DateTimeImmutable::createFromFormat('!Y-m-d', $repeatUntilValue, $ammanTimezone);
if (!$startDate || !$repeatUntil || $repeatUntil < $startDate) {
    json_error('Choose a valid first date and repeat-until date.', 422);
}
if ((int) $startDate->diff($repeatUntil)->format('%a') > 183) {
    json_error('Weekly schedules can be planned up to six months ahead.', 422);
}
$startTime = $input['start_time'] ?? '';
$endTime = $input['end_time'] ?? '';
if (!is_string($startTime) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $startTime)
    || !is_string($endTime) || !preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $endTime)) {
    json_error('Choose valid local start and end times.', 422);
}
$now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
$validatedOccurrences = [];
$utcTimezone = new DateTimeZone('UTC');
for ($date = $startDate; $date <= $repeatUntil; $date = $date->modify('+1 day')) {
    if (!isset($selectedWeekdays[(int) $date->format('N')])) {
        continue;
    }
    $localDate = $date->format('Y-m-d');
    $startsAt = (new DateTimeImmutable($localDate . ' ' . $startTime, $ammanTimezone))->setTimezone($utcTimezone);
    $endsAt = (new DateTimeImmutable($localDate . ' ' . $endTime, $ammanTimezone))->setTimezone($utcTimezone);
    if ($startsAt <= $now) {
        json_error('All weekly classes must be scheduled in the future.', 422);
    }
    if (!is_valid_class_time_range($startsAt, $endsAt, $now)) {
        json_error('Choose an end time after the start time; a class cannot exceed four hours.', 422);
    }
    $validatedOccurrences[] = ['starts_at' => $startsAt, 'ends_at' => $endsAt];
    if (count($validatedOccurrences) > 200) {
        json_error('This weekly pattern creates too many class dates.', 422);
    }
}
if (!$validatedOccurrences) {
    json_error('No selected weekday falls within the repeat date range.', 422);
}

try {
    $pdo = db();
    $pdo->beginTransaction();
    $trainerId = (int) $user['id'];
    if ($user['role'] !== 'TRAINER') {
        $trainerId = classes_id($input['trainer_id'] ?? null, 'trainer_id');
    }

    $trainer = trainer_find($pdo, $trainerId, true);
    if (!$trainer) {
        $pdo->rollBack();
        json_error('Choose an active trainer account.', 422);
    }

    $classTypeInsert = $pdo->prepare('INSERT INTO class_types (name) VALUES (:name) ON CONFLICT (name) DO NOTHING');
    $classTypeInsert->execute(['name' => $title]);
    $classTypeLookup = $pdo->prepare('SELECT id FROM class_types WHERE name = :name LIMIT 1');
    $classTypeLookup->execute(['name' => $title]);
    $classTypeId = (int) $classTypeLookup->fetchColumn();
    $pdo->exec("INSERT INTO rooms (name, max_capacity) VALUES ('Main Gym', 500) ON CONFLICT (name) DO NOTHING");
    $roomId = (int) $pdo->query("SELECT id FROM rooms WHERE name = 'Main Gym' LIMIT 1")->fetchColumn();
    $roomLock = $pdo->prepare('SELECT id, max_capacity FROM rooms WHERE id = :id FOR UPDATE');
    $roomLock->execute(['id' => $roomId]);
    $room = $roomLock->fetch();
    if (!$room) {
        $pdo->rollBack();
        json_error('A class room is not available.', 422);
    }
    if ((int) $capacity > (int) $room['max_capacity']) {
        $pdo->rollBack();
        json_error('Class capacity cannot exceed the selected room capacity.', 422);
    }

    $groupBytes = bin2hex(random_bytes(16));
    $scheduleGroupId = sprintf('%s-%s-%s-%s-%s', substr($groupBytes, 0, 8), substr($groupBytes, 8, 4), substr($groupBytes, 12, 4), substr($groupBytes, 16, 4), substr($groupBytes, 20, 12));

    $overlap = $pdo->prepare(
        'SELECT id FROM fitness_classes WHERE status = \'SCHEDULED\' '
        . 'AND start_time < :ends_at AND end_time > :starts_at '
        . 'AND (trainer_id = :trainer_id OR room_id = :room_id) LIMIT 1'
    );
    $insert = $pdo->prepare(
        'INSERT INTO fitness_classes (schedule_group_id, class_type_id, trainer_id, room_id, start_time, end_time, capacity) '
        . 'VALUES (:schedule_group_id, :class_type_id, :trainer_id, :room_id, :starts_at, :ends_at, :capacity) RETURNING id'
    );
    $classIds = [];
    foreach ($validatedOccurrences as $occurrence) {
        $overlap->execute([
            'trainer_id' => $trainerId,
            'room_id' => $roomId,
            'starts_at' => $occurrence['starts_at']->format('Y-m-d H:i:sP'),
            'ends_at' => $occurrence['ends_at']->format('Y-m-d H:i:sP'),
        ]);
        if ($overlap->fetch()) {
            $pdo->rollBack();
            json_error('The trainer or room already has a class during one of these weekly times.', 409);
        }

        $insert->execute([
            'schedule_group_id' => $scheduleGroupId,
            'class_type_id' => $classTypeId,
            'trainer_id' => $trainerId,
            'room_id' => $roomId,
            'starts_at' => $occurrence['starts_at']->format('Y-m-d H:i:sP'),
            'ends_at' => $occurrence['ends_at']->format('Y-m-d H:i:sP'),
            'capacity' => $capacity,
        ]);
        $classIds[] = (int) $insert->fetchColumn();
    }
    $pdo->commit();
    json_success(['schedule_group_id' => $scheduleGroupId, 'class_ids' => $classIds, 'occurrence_count' => count($classIds)], count($classIds) . ' weekly class occurrences scheduled successfully.', 201);
} catch (Throwable $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Class scheduling failed: ' . $exception->getMessage());
    json_error('We could not schedule this class right now.', 500);
}
