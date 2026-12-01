<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
require_once __DIR__ . '/../../helpers/payment_settings.php';
auth_require_method('GET');
$member = member_user();
$paymentId = positive_id($_GET['payment_id'] ?? null);
if ($paymentId === null) {
    json_error('Choose a valid payment receipt.', 422);
}

try {
    $query = db()->prepare(
        "SELECT pay.id, pay.membership_id, pay.amount, pay.currency, pay.payment_method AS method, "
        . 'pay.card_brand, pay.card_last4, pay.payment_type, '
        . 'pay.transaction_ref AS transaction_reference, pay.paid_at, u.full_name, p.name AS plan_name '
        . 'FROM payments pay JOIN users u ON u.id = pay.user_id '
        . 'LEFT JOIN memberships m ON m.id = pay.membership_id LEFT JOIN plans p ON p.id = m.plan_id '
        . 'WHERE pay.id = :payment_id AND pay.user_id = :member_id AND pay.payment_status = \'PAID\' LIMIT 1'
    );
    $query->execute(['payment_id' => $paymentId, 'member_id' => $member['id']]);
    $payment = $query->fetch();
    if (!$payment) {
        json_error('A completed payment receipt could not be found.', 404);
    }
    $payment['id'] = (int) $payment['id'];
    $payment['method'] = payment_api_method($payment['method']);
    $payment['receipt_number'] = 'PU-' . str_pad((string) $payment['id'], 8, '0', STR_PAD_LEFT);
    json_success(['receipt' => $payment]);
} catch (Throwable $exception) {
    error_log('Member payment receipt lookup failed: ' . $exception->getMessage());
    json_error('The payment receipt is temporarily unavailable.', 500);
}
