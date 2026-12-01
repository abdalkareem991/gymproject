<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
require_once __DIR__ . '/../../helpers/membership_plans.php';
auth_require_method('GET');
member_user();

try {
    $plans = membership_available_plans(db());
    json_success(['plans' => $plans]);
} catch (Throwable $exception) {
    error_log('Member plan lookup failed: ' . $exception->getMessage());
    json_error('Membership plans are temporarily unavailable.', 500);
}
