<?php
declare(strict_types=1);

require_once __DIR__ . '/../backend/config/db.php';

function operations_assert(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function operations_request(string $baseUrl, string $path, string $cookieFile, string $method = 'GET', ?array $payload = null, ?string $csrf = null): array
{
    $headers = ['Accept: application/json'];
    if ($payload !== null) {
        $headers[] = 'Content-Type: application/json';
    }
    if ($csrf !== null) {
        $headers[] = 'X-CSRF-Token: ' . $csrf;
    }
    $handle = curl_init($baseUrl . '/' . ltrim($path, '/'));
    curl_setopt_array($handle, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 15,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_COOKIEFILE => $cookieFile,
        CURLOPT_COOKIEJAR => $cookieFile,
    ]);
    if ($payload !== null) {
        curl_setopt($handle, CURLOPT_POSTFIELDS, json_encode($payload, JSON_THROW_ON_ERROR));
    }
    $raw = curl_exec($handle);
    if ($raw === false) {
        $error = curl_error($handle);
        curl_close($handle);
        throw new RuntimeException('HTTP request failed: ' . $error);
    }
    $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
    curl_close($handle);
    $body = json_decode($raw, true);
    operations_assert(is_array($body), 'Endpoint returned invalid JSON: ' . substr($raw, 0, 300));
    return ['status' => $status, 'body' => $body];
}

function operations_expect(array $response, int $status, string $name): array
{
    operations_assert(
        $response['status'] === $status,
        $name . ': expected HTTP ' . $status . ', received ' . $response['status']
        . ' with body ' . json_encode($response['body'], JSON_UNESCAPED_SLASHES)
    );
    return $response['body']['data'] ?? [];
}

function operations_login(string $baseUrl, string $email, string $password, string $cookieFile): array
{
    $initial = operations_expect(operations_request($baseUrl, 'api/auth/session.php', $cookieFile), 200, 'Initial session');
    $login = operations_expect(
        operations_request($baseUrl, 'api/auth/login.php', $cookieFile, 'POST', [
            'email' => $email,
            'password' => $password,
        ], $initial['csrf_token']),
        200,
        'Login ' . $email
    );
    return ['csrf' => $login['csrf_token'], 'user' => $login['user']];
}

$baseUrl = rtrim(getenv('SMART_GYM_BASE_URL') ?: 'http://localhost/gymproject', '/');
$suffix = bin2hex(random_bytes(7));
$password = 'Operation-Test-' . bin2hex(random_bytes(8));
$adminEmail = 'ops-admin-' . $suffix . '@example.test';
$memberEmail = 'ops-member-' . $suffix . '@example.test';
$trainerEmail = 'ops-trainer-' . $suffix . '@example.test';
$staffEmail = 'ops-staff-' . $suffix . '@example.test';
$planName = 'Integration Plan ' . $suffix;
$cookieFiles = [];
$ids = ['admin' => null, 'member' => null, 'trainer' => null, 'staff' => null, 'plan' => null, 'membership' => null, 'payment' => null, 'card_membership' => null, 'card_payment' => null, 'class' => null, 'class_type' => null, 'room' => null];
$pdo = null;
$passed = 0;
$exitCode = 0;

try {
    $pdo = db();
    foreach (['admin', 'member', 'staff'] as $roleKey) {
        $email = ${$roleKey . 'Email'};
        $role = strtoupper($roleKey);
        $insert = $pdo->prepare(
            'INSERT INTO users (full_name, email, password_hash, role, status) '
            . 'VALUES (:full_name, :email, :password_hash, :role, \'ACTIVE\')'
        );
        $insert->execute([
            'full_name' => 'Integration ' . ucfirst($roleKey),
            'email' => $email,
            'password_hash' => password_hash($password, PASSWORD_DEFAULT),
            'role' => $role,
        ]);
        $ids[$roleKey] = (int) db_last_insert_id($pdo, 'users');
    }

    foreach (['admin', 'member', 'staff'] as $key) {
        $cookieFiles[$key] = tempnam(sys_get_temp_dir(), 'gym-ops-' . $key . '-');
        operations_assert(is_string($cookieFiles[$key]), 'Could not create a cookie jar for ' . $key . '.');
    }
    $admin = operations_login($baseUrl, $adminEmail, $password, $cookieFiles['admin']);
    operations_assert($admin['user']['role'] === 'ADMIN', 'Test administrator role was not returned.');
    echo "PASS: admin session and role\n";
    $passed++;

    $trainer = operations_expect(operations_request($baseUrl, 'api/admin/team.php', $cookieFiles['admin'], 'POST', [
        'first_name' => 'Test',
        'last_name' => 'Trainer',
        'email' => $trainerEmail,
        'phone' => '',
        'password' => $password,
        'role' => 'TRAINER',
    ], $admin['csrf']), 201, 'Create trainer account');
    $ids['trainer'] = (int) $trainer['user']['id'];
    operations_assert($trainer['user']['role'] === 'TRAINER' && !array_key_exists('password_hash', $trainer['user']), 'Team account response leaked credentials or assigned the wrong role.');
    $teamPassword = $pdo->prepare('SELECT password_hash FROM users WHERE id = :id');
    $teamPassword->execute(['id' => $ids['trainer']]);
    operations_assert(password_verify($password, (string) $teamPassword->fetchColumn()), 'Team password was not securely hashed.');
    echo "PASS: administrator provisions a trainer with a hashed password\n";
    $passed++;

    $plan = operations_expect(operations_request($baseUrl, 'api/admin/plans.php', $cookieFiles['admin'], 'POST', [
        'name' => $planName,
        'description' => 'Temporary plan used by operational integration tests.',
        'duration_days' => 30,
        'price' => '20.00',
        'currency' => 'JOD',
    ], $admin['csrf']), 201, 'Create plan');
    $ids['plan'] = (int) $plan['plan_id'];
    operations_assert($ids['plan'] > 0, 'Plan creation did not return an identifier.');
    echo "PASS: administrator creates a membership plan\n";
    $passed++;

    $memberSearch = operations_expect(
        operations_request($baseUrl, 'api/admin/members.php?q=' . rawurlencode($memberEmail), $cookieFiles['admin']),
        200,
        'Search member'
    );
    operations_assert(count($memberSearch['members']) === 1 && $memberSearch['members'][0]['id'] === $ids['member'], 'Member lookup returned the wrong account.');
    echo "PASS: administrator can find a member\n";
    $passed++;

    $member = operations_login($baseUrl, $memberEmail, $password, $cookieFiles['member']);
    operations_expect(
        operations_request($baseUrl, 'api/admin/members.php?q=integration', $cookieFiles['member']),
        403,
        'Member cannot access administrator member controls'
    );
    operations_expect(
        operations_request($baseUrl, 'api/staff/members.php?directory=1', $cookieFiles['member']),
        403,
        'Member cannot access staff member directory'
    );
    echo "PASS: member role is blocked from administrator and staff controls\n";
    $passed++;

    $initialMemberDashboard = operations_expect(
        operations_request($baseUrl, 'api/member/dashboard.php', $cookieFiles['member']),
        200,
        'Member dashboard before subscription'
    );
    operations_assert(
        ($initialMemberDashboard['membership'] ?? null) === null
        && in_array($ids['plan'], array_map('intval', array_column($initialMemberDashboard['plans'] ?? [], 'id')), true),
        'The member dashboard must include available plans when the account has no membership.'
    );
    echo "PASS: member dashboard includes available plans without an active membership\n";
    $passed++;

    $today = (string) $pdo->query('SELECT CURRENT_DATE')->fetchColumn();
    $activation = operations_expect(operations_request($baseUrl, 'api/admin/memberships.php', $cookieFiles['admin'], 'POST', [
        'user_id' => $ids['member'],
        'plan_id' => $ids['plan'],
        'starts_on' => $today,
        'amount' => '20.00',
        'method' => 'CASH',
    ], $admin['csrf']), 201, 'Activate membership');
    $ids['membership'] = (int) $activation['membership_id'];
    $paymentQuery = $pdo->prepare('SELECT payment_status, payment_method, membership_id, amount FROM payments WHERE id = :id');
    $paymentQuery->execute(['id' => $activation['payment_id']]);
    $payment = $paymentQuery->fetch();
    $ids['payment'] = (int) $activation['payment_id'];
    operations_assert($payment && $payment['payment_status'] === 'PAID' && $payment['payment_method'] === 'CASH' && (int) $payment['membership_id'] === $ids['membership'], 'Membership payment was not atomically recorded.');
    echo "PASS: membership activation and payment are linked\n";
    $passed++;

    $classTypeBefore = $pdo->prepare('SELECT id FROM class_types WHERE name = :name');
    $classTypeBefore->execute(['name' => 'Operations test class ' . $suffix]);
    $previousClassTypeId = $classTypeBefore->fetchColumn();
    $roomBefore = $pdo->query("SELECT id FROM rooms WHERE name = 'Main Gym'")->fetchColumn();
    $classStart = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->modify('+5 days')->setTime(2, 17);
    $classEnd = $classStart->modify('+1 hour');
    $createdClass = operations_expect(operations_request($baseUrl, 'api/trainer/classes.php', $cookieFiles['admin'], 'POST', [
        'trainer_id' => $ids['trainer'],
        'title' => 'Operations test class ' . $suffix,
        'description' => '',
        'starts_at' => $classStart->format('Y-m-d\TH:i:s\Z'),
        'ends_at' => $classEnd->format('Y-m-d\TH:i:s\Z'),
        'capacity' => 5,
    ], $admin['csrf']), 201, 'Create test class');
    $ids['class'] = (int) $createdClass['class_id'];
    $classTypeLookup = $pdo->prepare('SELECT id FROM class_types WHERE name = :name');
    $classTypeLookup->execute(['name' => 'Operations test class ' . $suffix]);
    if ($previousClassTypeId === false) {
        $ids['class_type'] = (int) $classTypeLookup->fetchColumn();
    }
    if ($roomBefore === false) {
        $ids['room'] = (int) $pdo->query("SELECT id FROM rooms WHERE name = 'Main Gym'")->fetchColumn();
    }
    echo "PASS: administrator can schedule a class for an active trainer\n";
    $passed++;

    $staff = operations_login($baseUrl, $staffEmail, $password, $cookieFiles['staff']);
    operations_expect(
        operations_request($baseUrl, 'api/admin/members.php?q=integration', $cookieFiles['staff']),
        403,
        'Staff cannot access administrator member controls'
    );
    $staffDirectory = operations_expect(
        operations_request($baseUrl, 'api/staff/members.php?directory=1', $cookieFiles['staff']),
        200,
        'Staff member directory'
    );
    $directoryIds = array_map('intval', array_column($staffDirectory['members'] ?? [], 'id'));
    operations_assert(
        in_array($ids['member'], $directoryIds, true)
        && !in_array($ids['admin'], $directoryIds, true)
        && !in_array($ids['staff'], $directoryIds, true)
        && !in_array($ids['trainer'], $directoryIds, true),
        'The staff directory must include ordinary members only.'
    );
    echo "PASS: staff member controls exclude staff, trainers, and administrators\n";
    $passed++;
    operations_expect(operations_request($baseUrl, 'api/staff/checkin.php', $cookieFiles['staff'], 'POST', [
        'user_id' => $ids['member'],
        'notes' => 'Operational check-in test.',
    ], $staff['csrf']), 201, 'Staff check-in');
    $duplicateCheckIn = operations_request($baseUrl, 'api/staff/checkin.php', $cookieFiles['staff'], 'POST', [
        'user_id' => $ids['member'],
        'notes' => '',
    ], $staff['csrf']);
    operations_assert($duplicateCheckIn['status'] === 409, 'A second open check-in must be rejected.');
    operations_expect(operations_request($baseUrl, 'api/staff/checkout.php', $cookieFiles['staff'], 'POST', [
        'user_id' => $ids['member'],
    ], $staff['csrf']), 200, 'Staff check-out');
    $attendanceQuery = $pdo->prepare(
        'SELECT check_in_at, check_out_at FROM attendance_logs WHERE user_id = :user_id ORDER BY id DESC LIMIT 1'
    );
    $attendanceQuery->execute(['user_id' => $ids['member']]);
    $attendance = $attendanceQuery->fetch();
    operations_assert($attendance && $attendance['check_out_at'] !== null, 'Check-out timestamp was not saved.'); 
    echo "PASS: front desk check-in, duplicate protection, and check-out\n";
    $passed++;

    $memberDashboard = operations_expect(operations_request($baseUrl, 'api/member/dashboard.php', $cookieFiles['member']), 200, 'Member dashboard');
    operations_assert(($memberDashboard['membership']['status'] ?? null) === 'ACTIVE', 'The active membership status was not returned.');
    operations_assert(($memberDashboard['plans'] ?? null) === [], 'The dashboard should not include purchase plans for an active member.');
    $overlapRequest = operations_request($baseUrl, 'api/admin/memberships.php', $cookieFiles['admin'], 'POST', [
        'user_id' => $ids['member'],
        'plan_id' => $ids['plan'],
        'starts_on' => $today,
        'amount' => '20.00',
        'method' => 'CASH',
    ], $admin['csrf']);
    operations_assert($overlapRequest['status'] === 409, 'An overlapping active membership must be rejected.');
    echo "PASS: overlapping membership activation is rejected\n";
    $passed++;
    $booking = operations_request($baseUrl, 'api/classes/book.php', $cookieFiles['member'], 'POST', [
        'class_id' => $ids['class'],
    ], $member['csrf']);
    operations_assert($booking['status'] === 201, 'An active membership must be able to book a class.');
    echo "PASS: an active membership can book a class\n";
    $passed++;

    operations_expect(operations_request($baseUrl, 'api/staff/checkin.php', $cookieFiles['staff'], 'POST', [
        'user_id' => $ids['member'],
        'notes' => 'Active membership access test.',
    ], $staff['csrf']), 201, 'Staff check-in for active membership');
    operations_expect(operations_request($baseUrl, 'api/staff/checkout.php', $cookieFiles['staff'], 'POST', [
        'user_id' => $ids['member'],
    ], $staff['csrf']), 200, 'Staff check-out for active membership');
    echo "PASS: an active membership allows front desk check-in and check-out\n";
    $passed++;

    $invalidCard = operations_request($baseUrl, 'api/member/simulated-payment.php', $cookieFiles['member'], 'POST', [
        'plan_id' => $ids['plan'],
        'card_last4' => '123',
        'card_brand' => 'VISA',
        'transaction_ref' => 'PU-' . strtoupper(bin2hex(random_bytes(16))),
    ], $member['csrf']);
    operations_assert($invalidCard['status'] === 422, 'Card payment must reject last-four values that are not four digits.');
    echo "PASS: card payment rejects malformed card metadata\n";
    $passed++;

    $cardPayment = operations_expect(operations_request($baseUrl, 'api/member/simulated-payment.php', $cookieFiles['member'], 'POST', [
        'plan_id' => $ids['plan'],
        'card_last4' => '4242',
        'card_brand' => 'VISA',
        'transaction_ref' => 'PU-' . strtoupper(bin2hex(random_bytes(16))),
    ], $member['csrf']), 201, 'Simulated card payment');
    $ids['card_payment'] = (int) $cardPayment['payment_id'];
    $paymentDetails = $pdo->prepare('SELECT user_id, membership_id, amount, currency, payment_method, payment_status, card_brand, card_last4, transaction_ref FROM payments WHERE id = :id');
    $paymentDetails->execute(['id' => $ids['card_payment']]);
    $cardRecord = $paymentDetails->fetch();
    $ids['card_membership'] = (int) ($cardRecord['membership_id'] ?? 0);
    operations_assert($cardRecord && $cardRecord['payment_method'] === 'CARD' && $cardRecord['payment_status'] === 'PAID' && $cardRecord['card_brand'] === 'VISA' && trim($cardRecord['card_last4']) === '4242', 'Card payment metadata was not recorded correctly.');
    operations_assert((float) $cardRecord['amount'] === 20.0 && $cardRecord['currency'] === 'JOD', 'The card payment amount did not come from the active plan.');
    $membershipCheck = $pdo->prepare('SELECT status, payment_status FROM memberships WHERE id = :id');
    $membershipCheck->execute(['id' => $ids['card_membership']]);
    $cardMembership = $membershipCheck->fetch();
    operations_assert($cardMembership && $cardMembership['status'] === 'ACTIVE' && $cardMembership['payment_status'] === 'PAID', 'Card payment did not activate its membership.');
    $receipt = operations_expect(operations_request($baseUrl, 'api/member/receipt.php?payment_id=' . $ids['card_payment'], $cookieFiles['member']), 200, 'Card payment receipt');
    operations_assert(($receipt['receipt']['card_last4'] ?? null) === '4242' && !array_key_exists('card_number', $receipt['receipt']) && !array_key_exists('cvv', $receipt['receipt']), 'The receipt omitted card metadata or exposed sensitive card fields.');
    operations_assert(($receipt['receipt']['method'] ?? null) === 'CARD' && ($receipt['receipt']['full_name'] ?? null) === 'Integration Member', 'The receipt does not contain the member and card payment details.');
    $duplicateCardPayment = operations_expect(operations_request($baseUrl, 'api/member/simulated-payment.php', $cookieFiles['member'], 'POST', [
        'plan_id' => $ids['plan'],
        'card_last4' => '4242',
        'card_brand' => 'VISA',
        'transaction_ref' => $cardRecord['transaction_ref'],
    ], $member['csrf']), 200, 'Idempotent card payment retry');
    operations_assert((int) $duplicateCardPayment['payment_id'] === $ids['card_payment'], 'A repeated payment reference created a second payment.');
    echo "PASS: simulated card payment, activation, receipt privacy, and retry safety\n";
    $passed++;
} catch (Throwable $exception) {
    fwrite(STDERR, 'FAIL: ' . $exception->getMessage() . PHP_EOL);
    $exitCode = 1;
} finally {
    if ($pdo instanceof PDO) {
        try {
            $pdo->beginTransaction();
            if ($ids['card_payment']) {
                $pdo->prepare('DELETE FROM payments WHERE id = :id')->execute(['id' => $ids['card_payment']]);
            }
            if ($ids['card_membership']) {
                $pdo->prepare('DELETE FROM memberships WHERE id = :id')->execute(['id' => $ids['card_membership']]);
            }
            if ($ids['membership']) {
                $pdo->prepare('DELETE FROM payments WHERE membership_id = :id')->execute(['id' => $ids['membership']]);
                $pdo->prepare('DELETE FROM attendance_logs WHERE membership_id = :id')->execute(['id' => $ids['membership']]);
                $pdo->prepare('DELETE FROM memberships WHERE id = :id')->execute(['id' => $ids['membership']]);
            }
            if ($ids['class']) {
                $pdo->prepare('DELETE FROM class_bookings WHERE class_id = :id')->execute(['id' => $ids['class']]);
                $pdo->prepare('DELETE FROM fitness_classes WHERE id = :id')->execute(['id' => $ids['class']]);
            }
            if ($ids['class_type']) {
                $pdo->prepare('DELETE FROM class_types WHERE id = :id AND NOT EXISTS (SELECT 1 FROM fitness_classes WHERE class_type_id = :id)')->execute(['id' => $ids['class_type']]);
            }
            if ($ids['room']) {
                $pdo->prepare('DELETE FROM rooms WHERE id = :id AND NOT EXISTS (SELECT 1 FROM fitness_classes WHERE room_id = :id)')->execute(['id' => $ids['room']]);
            }
            if ($ids['plan']) {
                $pdo->prepare('DELETE FROM plans WHERE id = :id')->execute(['id' => $ids['plan']]);
            }
            foreach (['admin', 'member', 'trainer', 'staff'] as $key) {
                if ($ids[$key]) {
                    $pdo->prepare('DELETE FROM users WHERE id = :id')->execute(['id' => $ids[$key]]);
                }
            }
            $pdo->commit();
        } catch (Throwable $cleanupException) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            fwrite(STDERR, 'CLEANUP FAILED: ' . $cleanupException->getMessage() . PHP_EOL);
            $exitCode = 1;
        }
    }
    foreach ($cookieFiles as $cookieFile) {
        if (is_string($cookieFile) && is_file($cookieFile)) {
            unlink($cookieFile);
        }
    }
}

if ($exitCode !== 0) {
    exit(1);
}
echo PHP_EOL . sprintf("%d operational integration checks passed; fixtures cleaned up.\n", $passed);
