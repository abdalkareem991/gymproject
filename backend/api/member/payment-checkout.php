<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';

auth_require_method('POST');
member_user();
auth_require_csrf();
json_error('Online card checkout is unavailable. Please complete payment at reception by cash or bank transfer.', 503);
