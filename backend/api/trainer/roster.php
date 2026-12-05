<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
auth_require_method('GET');
$user = trainer_management_user();
$classId = classes_id($_GET['class_id'] ?? null);

try {
    $classQuery = db()->prepare(
        'SELECT c.id, c.trainer_id, c.start_time AS starts_at, c.end_time AS ends_at, c.status, c.capacity, ct.name AS title '
        . 'FROM fitness_classes c JOIN class_types ct ON ct.id = c.class_type_id WHERE c.id = :id LIMIT 1'
    );
    $classQuery->execute(['id' => $classId]);
    $class = $classQuery->fetch();
    if (!$class) {
        json_error('Class not found or access denied.', 404);
    }
    if (!trainer_can_manage($user, $class)) {
        json_error('Only the assigned trainer or an administrator can view this roster.', 403);
    }

    $rosterQuery = db()->prepare(
        'SELECT b.id AS booking_id, b.status AS booking_status, b.booked_at, '
        . 'u.id AS user_id, u.member_code, u.phone, SPLIT_PART(u.full_name, \' \', 1) AS first_name, '
        . 'BTRIM(SUBSTRING(u.full_name FROM CHAR_LENGTH(SPLIT_PART(u.full_name, \' \', 1)) + 1)) AS last_name, u.email, '
        . 'CASE WHEN EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id '
        . 'AND m.status IN (\'ACTIVE\', \'EXPIRING\') AND m.start_date <= CURRENT_DATE AND m.end_date >= CURRENT_DATE) '
        . 'THEN \'ACTIVE\' ELSE \'INACTIVE\' END AS subscription_status '
        . 'FROM class_bookings b JOIN users u ON u.id = b.user_id '
        . 'WHERE b.class_id = :class_id AND b.status <> \'CANCELLED\' ORDER BY u.full_name'
    );
    $rosterQuery->execute(['class_id' => $classId]);
    $roster = $rosterQuery->fetchAll();
    foreach ($roster as &$booking) {
        if ($booking['booking_status'] === 'CONFIRMED') $booking['booking_status'] = 'BOOKED';
        $booking['booking_id'] = (int) $booking['booking_id'];
        $booking['user_id'] = (int) $booking['user_id'];
    }
    unset($booking);
    $class['id'] = (int) $class['id'];
    $class['capacity'] = (int) $class['capacity'];
    json_success(['class' => $class, 'roster' => $roster]);
} catch (Throwable $exception) {
    error_log('Class roster lookup failed: ' . $exception->getMessage());
    json_error('The class roster is temporarily unavailable.', 500);
}
