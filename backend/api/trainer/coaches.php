<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
$operator = auth_require_roles(['ADMIN', 'STAFF'], 'Only administrators and staff can assign a trainer to a class.');
$method = $_SERVER['REQUEST_METHOD'] ?? '';

if ($method !== 'GET') {
    header('Allow: GET');
    json_error('Method not allowed.', 405);
}

try {
    $query = db()->query(
        'SELECT id, BTRIM(full_name) AS full_name '
        . 'FROM users '
        . 'WHERE role = \'TRAINER\' AND status = \'ACTIVE\' AND BTRIM(full_name) <> \'\' '
        . 'ORDER BY BTRIM(full_name), id LIMIT 200'
    );
    $trainers = $query->fetchAll();
    foreach ($trainers as &$trainer) {
        $trainer['id'] = (int) $trainer['id'];
    }
    unset($trainer);

    json_success(['trainers' => $trainers]);
} catch (Throwable $exception) {
    error_log('Active trainer directory lookup failed for account ' . $operator['id'] . ': ' . $exception->getMessage());
    json_error('The active trainer list is temporarily unavailable.', 500);
}
