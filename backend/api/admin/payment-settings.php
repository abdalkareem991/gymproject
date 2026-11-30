<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
require_once __DIR__ . '/../../helpers/payment_settings.php';
require_once __DIR__ . '/../../helpers/payment_gateway.php';

admin_user();
$method = $_SERVER['REQUEST_METHOD'] ?? '';

if ($method === 'GET') {
    $settings = payment_settings_load();
    $settings['gateway_configured'] = false;
    $settings['gateway_provider'] = null;
    json_success(['settings' => $settings]);
}

if ($method === 'PATCH') {
    auth_require_csrf();
    json_error('Payment methods use fixed defaults because this project has no payment settings table. Cash and bank transfer are available; online payments are disabled.', 409);
}

header('Allow: GET, PATCH');
json_error('Method not allowed.', 405);
