<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
auth_require_method('GET');
staff_user();

try {
    $count = (int) db()->query("SELECT COUNT(*) FROM memberships WHERE status = 'PENDING'")->fetchColumn();
    json_success(['pending_membership_requests' => $count]);
} catch (Throwable $exception) {
    error_log('Membership notification lookup failed: ' . $exception->getMessage());
    json_error('Membership notifications are temporarily unavailable.', 500);
}
