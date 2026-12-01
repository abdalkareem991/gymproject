<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
auth_require_method('POST');
$member = member_user();
auth_require_csrf();
$input = auth_json_input();

$planId = positive_id($input['plan_id'] ?? null);
$cardLast4 = trim((string) ($input['card_last4'] ?? ''));
$cardBrand = strtoupper(trim((string) ($input['card_brand'] ?? 'CARD')));
$transactionRef = strtoupper(trim((string) ($input['transaction_ref'] ?? '')));

if ($planId === null) {
    json_error('Choose a valid membership plan.', 422);
}
if (!preg_match('/^[0-9]{4}$/', $cardLast4)) {
    json_error('The card number must contain exactly 16 digits.', 422);
}
if (!in_array($cardBrand, ['VISA', 'MASTERCARD', 'DISCOVER', 'CARD'], true)) {
    json_error('Choose a supported card brand.', 422);
}
if (!preg_match('/^PU-[A-F0-9]{16,40}$/', $transactionRef)) {
    json_error('The payment reference is invalid. Please try again.', 422);
}

try {
    $pdo = db();
    $pdo->beginTransaction();

    $account = $pdo->prepare(
        'SELECT id FROM users WHERE id = :id AND role = \'MEMBER\' AND status = \'ACTIVE\' FOR UPDATE'
    );
    $account->execute(['id' => $member['id']]);
    if (!$account->fetch()) {
        $pdo->rollBack();
        json_error('Your member account is not active.', 403);
    }

    // Return the original receipt when the browser retries after a lost response.
    $existingPayment = $pdo->prepare(
        'SELECT id FROM payments WHERE user_id = :user_id AND transaction_ref = :transaction_ref AND payment_status = \'PAID\' LIMIT 1'
    );
    $existingPayment->execute(['user_id' => $member['id'], 'transaction_ref' => $transactionRef]);
    $existingPaymentId = $existingPayment->fetchColumn();
    if ($existingPaymentId !== false) {
        $pdo->commit();
        json_success(['payment_id' => (int) $existingPaymentId], 'Payment is already recorded.');
    }

    $planQuery = $pdo->prepare(
        'SELECT id, duration_days, price, currency FROM plans WHERE id = :id AND is_active = TRUE FOR UPDATE'
    );
    $planQuery->execute(['id' => $planId]);
    $plan = $planQuery->fetch();
    if (!$plan) {
        $pdo->rollBack();
        json_error('Choose an available membership plan.', 404);
    }

    $pending = $pdo->prepare(
        'SELECT id FROM memberships WHERE user_id = :id AND status = \'PENDING\' LIMIT 1 FOR UPDATE'
    );
    $pending->execute(['id' => $member['id']]);
    if ($pending->fetch()) {
        $pdo->rollBack();
        json_error('You already have a membership request waiting for review.', 409);
    }

    $current = $pdo->prepare(
        'SELECT end_date FROM memberships WHERE user_id = :id AND status IN (\'ACTIVE\', \'EXPIRING\') '
        . 'AND end_date >= CURRENT_DATE ORDER BY end_date DESC LIMIT 1 FOR UPDATE'
    );
    $current->execute(['id' => $member['id']]);
    $currentEnd = $current->fetchColumn();
    $starts = $currentEnd
        ? (new DateTimeImmutable((string) $currentEnd, new DateTimeZone('UTC')))->modify('+1 day')
        : new DateTimeImmutable('today', new DateTimeZone('UTC'));
    $ends = $starts->modify('+' . ((int) $plan['duration_days'] - 1) . ' days');

    $membershipInsert = $pdo->prepare(
        'INSERT INTO memberships (user_id, plan_id, start_date, end_date, status, payment_status) '
        . 'VALUES (:user_id, :plan_id, :start_date, :end_date, \'ACTIVE\', \'PAID\')'
    );
    $membershipInsert->execute([
        'user_id' => $member['id'],
        'plan_id' => $planId,
        'start_date' => $starts->format('Y-m-d'),
        'end_date' => $ends->format('Y-m-d'),
    ]);
    $membershipId = (int) db_last_insert_id($pdo, 'memberships');

    $paymentInsert = $pdo->prepare(
        'INSERT INTO payments '
        . '(user_id, membership_id, amount, currency, payment_method, payment_type, card_brand, card_last4, payment_status, transaction_ref, paid_at) '
        . 'VALUES (:user_id, :membership_id, :amount, :currency, \'CARD\', \'SUBSCRIPTION\', :card_brand, :card_last4, \'PAID\', :transaction_ref, CURRENT_TIMESTAMP)'
    );
    $paymentInsert->execute([
        'user_id' => $member['id'],
        'membership_id' => $membershipId,
        'amount' => $plan['price'],
        'currency' => $plan['currency'],
        'card_brand' => $cardBrand,
        'card_last4' => $cardLast4,
        'transaction_ref' => $transactionRef,
    ]);
    $paymentId = (int) db_last_insert_id($pdo, 'payments');
    $pdo->commit();

    json_success([
        'payment_id' => $paymentId,
        'membership_id' => $membershipId,
        'amount' => $plan['price'],
        'currency' => $plan['currency'],
    ], 'Card payment recorded and membership activated.', 201);
} catch (Throwable $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Simulated card payment failed: ' . $exception->getMessage());
    json_error('The card payment could not be recorded. Please try again.', 500);
}
