<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
auth_require_method('GET');
staff_user();

try {
    $requests = db()->query(
        'SELECT m.id AS membership_id, m.user_id, m.plan_id, m.start_date, m.end_date, m.created_at, '
        . 'u.member_code, u.full_name, u.email, u.phone, p.name AS plan_name, p.price, p.currency, p.duration_days '
        . 'FROM memberships m JOIN users u ON u.id = m.user_id JOIN plans p ON p.id = m.plan_id '
        . 'WHERE m.status = \'PENDING\' AND u.role = \'MEMBER\' AND u.status = \'ACTIVE\' '
        . 'ORDER BY m.created_at ASC, m.id ASC LIMIT 500'
    )->fetchAll();
    foreach ($requests as &$request) {
        $request['membership_id'] = (int) $request['membership_id'];
        $request['user_id'] = (int) $request['user_id'];
        $request['plan_id'] = (int) $request['plan_id'];
        $request['duration_days'] = (int) $request['duration_days'];
    }
    unset($request);
    json_success(['requests' => $requests]);
} catch (Throwable $exception) {
    error_log('Staff membership request lookup failed: ' . $exception->getMessage());
    json_error('Membership requests are temporarily unavailable.', 500);
}
