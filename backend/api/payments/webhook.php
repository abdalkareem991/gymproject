<?php
declare(strict_types=1);

require_once __DIR__ . '/../../helpers/response.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    json_error('Method not allowed.', 405);
}

json_error('Online payment settlement is unavailable because this project does not use a hosted checkout table.', 503);
