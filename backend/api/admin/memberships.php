<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
require_once __DIR__ . '/../../helpers/payment_settings.php';
$admin = admin_user();
$methodRequest = $_SERVER['REQUEST_METHOD'] ?? '';

if ($methodRequest === 'GET') {
    try {
        $requests = db()->query(
            'SELECT m.id, m.user_id AS member_id, m.plan_id, m.start_date, m.end_date, m.created_at, '
            . 'u.full_name, u.email, u.phone, p.name AS plan_name, p.price, p.currency '
            . 'FROM memberships m JOIN users u ON u.id = m.user_id JOIN plans p ON p.id = m.plan_id '
            . 'WHERE m.status = \'PENDING\' ORDER BY m.created_at ASC LIMIT 500'
        )->fetchAll();
        foreach ($requests as &$request) {
            $request['id'] = (int) $request['id'];
            $request['member_id'] = (int) $request['member_id'];
            $request['plan_id'] = (int) $request['plan_id'];
        }
        unset($request);
        json_success(['requests' => $requests]);
    } catch (Throwable $exception) {
        error_log('Pending membership lookup failed: ' . $exception->getMessage());
        json_error('Pending membership requests are temporarily unavailable.', 500);
    }
}

if ($methodRequest === 'PATCH') {
    auth_require_csrf();
    $input = auth_json_input();
    $membershipId = positive_id($input['membership_id'] ?? null);
    $decision = $input['decision'] ?? '';
    $method = $input['method'] ?? 'CASH';
    $amount = $input['amount'] ?? null;
    if ($membershipId === null || !in_array($decision, ['APPROVED', 'REJECTED'], true)) {
        json_error('Choose a valid membership request and decision.', 422);
    }
    if ($decision === 'APPROVED' && (!is_valid_payment_amount($amount) || !is_string($method))) {
        json_error('Enter a valid payment amount and method to activate the membership.', 422);
    }
    if ($decision === 'APPROVED') {
        try {
            if (!payment_method_is_enabled($method)) {
                json_error('This manual payment method is disabled. Refresh payment settings and try again.', 422);
            }
        } catch (Throwable $exception) {
            error_log('Membership review payment method validation failed: ' . $exception->getMessage());
            json_error('Payment options are unavailable. Initialize the payment settings and try again.', 500);
        }
    }
    try {
        $pdo = db();
        $pdo->beginTransaction();
        $query = $pdo->prepare(
            'SELECT m.id, m.user_id AS member_id, m.plan_id, m.start_date, m.end_date, u.status AS user_status, u.role AS user_role, '
            . 'p.currency FROM memberships m JOIN users u ON u.id = m.user_id JOIN plans p ON p.id = m.plan_id '
            . 'WHERE m.id = :id AND m.status = \'PENDING\' FOR UPDATE'
        );
        $query->execute(['id' => $membershipId]);
        $membership = $query->fetch();
        if (!$membership) {
            $pdo->rollBack();
            json_error('Pending membership request not found.', 404);
        }
        if (payment_membership_has_pending_checkout($membershipId, $pdo)) {
            $pdo->rollBack();
            json_error('This membership has an online checkout in progress. Wait for its result before reviewing it.', 409);
        }
        if ($decision === 'REJECTED') {
            $update = $pdo->prepare('UPDATE memberships SET status = \'CANCELLED\' WHERE id = :id');
            $update->execute(['id' => $membershipId]);
        } else {
            if ($membership['user_status'] !== 'ACTIVE' || $membership['user_role'] !== 'MEMBER') {
                $pdo->rollBack();
                json_error('Activate the user account before approving this membership.', 409);
            }
            $update = $pdo->prepare('UPDATE memberships SET status = \'ACTIVE\', payment_status = \'PAID\' WHERE id = :id');
            $update->execute(['id' => $membershipId]);
            $payment = $pdo->prepare(
                'INSERT INTO payments (user_id, membership_id, amount, currency, payment_method, payment_type, payment_status, paid_at) '
                . 'VALUES (:member_id, :membership_id, :amount, :currency, :method, \'SUBSCRIPTION\', \'PAID\', CURRENT_TIMESTAMP)'
            );
            $payment->execute([
                'member_id' => $membership['member_id'],
                'membership_id' => $membershipId,
                'amount' => number_format((float) $amount, 2, '.', ''),
                'currency' => $membership['currency'],
                'method' => payment_database_method($method),
            ]);
        }
        $pdo->commit();
        $nameQuery = $pdo->prepare('SELECT full_name FROM users WHERE id = :id');
        $nameQuery->execute(['id' => $membership['member_id']]);
        admin_audit_record((int) $admin['id'], $decision === 'APPROVED' ? 'MEMBERSHIP_APPROVED' : 'MEMBERSHIP_REJECTED', (int) $membership['member_id'], (string) $nameQuery->fetchColumn(), ['membership_id' => $membershipId]);
        json_success(['membership_id' => $membershipId, 'status' => $decision === 'APPROVED' ? 'ACTIVE' : 'CANCELLED'], 'Membership request updated.');
    } catch (Throwable $exception) {
        if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
        error_log('Pending membership review failed: ' . $exception->getMessage());
        json_error('The membership request could not be updated right now.', 500);
    }
}

if ($methodRequest !== 'POST') {
    header('Allow: GET, POST, PATCH');
    json_error('Method not allowed.', 405);
}
auth_require_method('POST');
auth_require_csrf();
$input = auth_json_input();
$memberId = positive_id($input['user_id'] ?? null);
$planId = positive_id($input['plan_id'] ?? null);
$startsOn = parse_utc_date($input['starts_on'] ?? null);
$amount = $input['amount'] ?? null;
$method = $input['method'] ?? 'CASH';

if ($memberId === null || $planId === null || !$startsOn) {
    json_error('Choose an active member, plan, and valid start date.', 422);
}
if ($startsOn < new DateTimeImmutable('today', new DateTimeZone('UTC'))) {
    json_error('Memberships cannot start in the past.', 422);
}
if (!is_valid_payment_amount($amount)) {
    json_error('Enter a payment amount greater than zero with up to two decimal places.', 422);
}
if (!is_string($method)) {
    json_error('Choose an enabled manual payment method.', 422);
}
try {
    if (!payment_method_is_enabled($method)) {
        json_error('Choose an enabled manual payment method.', 422);
    }
} catch (Throwable $exception) {
    error_log('Membership payment method validation failed: ' . $exception->getMessage());
    json_error('Payment options are unavailable. Initialize the payment settings and try again.', 500);
}

try {
    $pdo = db();
    $pdo->beginTransaction();
    $memberQuery = $pdo->prepare(
        'SELECT id FROM users WHERE id = :id AND role = \'MEMBER\' AND status = \'ACTIVE\' FOR UPDATE'
    );
    $memberQuery->execute(['id' => $memberId]);
    $member = $memberQuery->fetch();
    $memberQuery->closeCursor();
    if (!$member) {
        $pdo->rollBack();
        json_error('This active member account could not be found.', 404);
    }

    $planQuery = $pdo->prepare(
        'SELECT id, duration_days, price, currency FROM plans WHERE id = :id AND is_active = TRUE'
    );
    $planQuery->execute(['id' => $planId]);
    $plan = $planQuery->fetch();
    $planQuery->closeCursor();
    if (!$plan) {
        $pdo->rollBack();
        json_error('Choose an active membership plan.', 404);
    }

    $endsOn = $startsOn->modify('+' . ((int) $plan['duration_days'] - 1) . ' days');
    $existingQuery = $pdo->prepare(
        'SELECT EXISTS (SELECT 1 FROM memberships WHERE user_id = :member_id '
        . 'AND status IN (\'PENDING\', \'ACTIVE\', \'EXPIRING\') '
        . 'AND start_date <= :end_date AND end_date >= :start_date)'
    );
    $existingQuery->execute([
        'member_id' => $memberId,
        'start_date' => $startsOn->format('Y-m-d'),
        'end_date' => $endsOn->format('Y-m-d'),
    ]);
    $hasOverlap = filter_var($existingQuery->fetchColumn(), FILTER_VALIDATE_BOOLEAN);
    $existingQuery->closeCursor();
    if ($hasOverlap) {
        $pdo->rollBack();
        json_error('This member already has a membership covering the selected start date.', 409);
    }
    $membershipInsert = $pdo->prepare(
        'INSERT INTO memberships (user_id, plan_id, start_date, end_date, status, payment_status) '
        . 'VALUES (:member_id, :plan_id, :start_date, :end_date, \'ACTIVE\', \'PAID\')'
    );
    $membershipInsert->execute([
        'member_id' => $memberId,
        'plan_id' => $planId,
        'start_date' => $startsOn->format('Y-m-d'),
        'end_date' => $endsOn->format('Y-m-d'),
    ]);
    $membershipId = (int) db_last_insert_id($pdo, 'memberships');

    $paymentInsert = $pdo->prepare(
        'INSERT INTO payments (user_id, membership_id, amount, currency, payment_method, payment_type, payment_status, paid_at) '
        . 'VALUES (:member_id, :membership_id, :amount, :currency, :method, \'SUBSCRIPTION\', \'PAID\', CURRENT_TIMESTAMP)'
    );
    $paymentInsert->execute([
        'member_id' => $memberId,
        'membership_id' => $membershipId,
        'amount' => number_format((float) $amount, 2, '.', ''),
        'currency' => $plan['currency'],
        'method' => payment_database_method($method),
    ]);
    $paymentId = (int) db_last_insert_id($pdo, 'payments');
    $pdo->commit();
    $memberNameQuery = $pdo->prepare('SELECT full_name FROM users WHERE id = :id');
    $memberNameQuery->execute(['id' => $memberId]);
    admin_audit_record((int) $admin['id'], 'MEMBERSHIP_ACTIVATED', $memberId, (string) $memberNameQuery->fetchColumn(), ['membership_id' => $membershipId, 'plan_id' => $planId]);

    json_success([
        'membership_id' => $membershipId,
        'payment_id' => $paymentId,
        'starts_on' => $startsOn->format('Y-m-d'),
        'ends_on' => $endsOn->format('Y-m-d'),
        'currency' => $plan['currency'],
    ], 'Membership activated and payment recorded.', 201);
} catch (Throwable $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Membership activation failed: ' . $exception->getMessage());
    json_error('The membership could not be activated right now.', 500);
}
