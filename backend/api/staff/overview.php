<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
auth_require_method('GET');
staff_user();

try {
    $attendance = db()->query(
        'SELECT a.id, a.check_in_at, a.check_out_at, '
        . 'SPLIT_PART(u.full_name, \' \', 1) AS first_name, '
        . 'BTRIM(SUBSTRING(u.full_name FROM CHAR_LENGTH(SPLIT_PART(u.full_name, \' \', 1)) + 1)) AS last_name, u.email, '
        . 'm.status AS membership_status, p.name AS plan_name '
        . 'FROM attendance_logs a JOIN users u ON u.id = a.user_id '
        . 'LEFT JOIN memberships m ON m.id = a.membership_id LEFT JOIN plans p ON p.id = m.plan_id '
        . 'WHERE a.check_in_at >= CURRENT_DATE ORDER BY a.check_in_at DESC LIMIT 25'
    )->fetchAll();
    $payments = db()->query(
        "SELECT p.id, p.amount, p.currency, CASE p.payment_method WHEN 'TRANSFER' THEN 'BANK_TRANSFER' ELSE p.payment_method END AS method, p.paid_at, "
        . 'SPLIT_PART(u.full_name, \' \', 1) AS first_name, '
        . 'BTRIM(SUBSTRING(u.full_name FROM CHAR_LENGTH(SPLIT_PART(u.full_name, \' \', 1)) + 1)) AS last_name, u.email '
        . 'FROM payments p JOIN users u ON u.id = p.user_id '
        . 'WHERE p.payment_method IN (\'CASH\', \'TRANSFER\') AND p.payment_status = \'PAID\' AND p.paid_at >= CURRENT_DATE '
        . 'ORDER BY p.paid_at DESC LIMIT 20'
    )->fetchAll();
    $checkins = db()->query('SELECT COUNT(*) FROM attendance_logs WHERE check_in_at >= CURRENT_DATE')->fetchColumn();
    $inside = db()->query('SELECT COUNT(DISTINCT user_id) FROM attendance_logs WHERE check_out_at IS NULL')->fetchColumn();
    $activeMembers = db()->query(
        'SELECT COUNT(DISTINCT m.user_id) FROM memberships m JOIN users u ON u.id = m.user_id '
        . 'WHERE u.role = \'MEMBER\' AND u.status = \'ACTIVE\' AND m.status IN (\'ACTIVE\', \'EXPIRING\') '
        . 'AND m.start_date <= CURRENT_DATE AND m.end_date >= CURRENT_DATE'
    )->fetchColumn();
    $pendingMemberships = db()->query('SELECT COUNT(*) FROM memberships WHERE status = \'PENDING\'')->fetchColumn();
    $revenueQuery = db()->query(
        'SELECT currency, COALESCE(SUM(amount), 0) AS total FROM payments '
        . 'WHERE payment_method IN (\'CASH\', \'TRANSFER\') AND payment_status = \'PAID\' AND paid_at >= CURRENT_DATE '
        . 'GROUP BY currency ORDER BY currency'
    );
    $cashTotals = array_map(static fn (array $row): array => [
        'currency' => $row['currency'],
        'total' => number_format((float) $row['total'], 2, '.', ''),
    ], $revenueQuery->fetchAll());
    json_success([
        'checkins_today' => (int) $checkins,
        'members_inside' => (int) $inside,
        'active_members' => (int) $activeMembers,
        'pending_memberships' => (int) $pendingMemberships,
        'cash_today' => $cashTotals,
        'attendance' => $attendance,
        'payments' => $payments,
    ]);
} catch (Throwable $exception) {
    error_log('Staff overview failed: ' . $exception->getMessage());
    json_error('Reception data is temporarily unavailable.', 500);
}
