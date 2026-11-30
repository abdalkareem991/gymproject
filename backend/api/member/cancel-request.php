<?php
declare(strict_types=1);

require_once __DIR__ . '/common.php';
require_once __DIR__ . '/../../helpers/payment_settings.php';

auth_require_method('POST');
$member = member_user();
auth_require_csrf();
$input = auth_json_input();
$membershipId = positive_id($input['membership_id'] ?? null);
if ($membershipId === null) {
    json_error('Choose a valid membership request.', 422);
}

try {
    $pdo = db();
    $pdo->beginTransaction();
    $request = $pdo->prepare(
        'SELECT id FROM memberships WHERE id = :id AND member_id = :member_id AND status = \'PENDING\' FOR UPDATE'
    );
    $request->execute(['id' => $membershipId, 'member_id' => $member['id']]);
    if (!$request->fetch()) {
        $pdo->rollBack();
        json_error('This pending membership request was not found.', 404);
    }

    if (payment_membership_has_pending_checkout($membershipId, $pdo)) {
        $pdo->rollBack();
        json_error('This request has a card payment in progress. Wait for the payment result before cancelling.', 409);
    }

    $completedPayment = $pdo->prepare(
        'SELECT id FROM payments WHERE membership_id = :membership_id AND status = \'COMPLETED\' LIMIT 1'
    );
    $completedPayment->execute(['membership_id' => $membershipId]);
    if ($completedPayment->fetch()) {
        $pdo->rollBack();
        json_error('A paid membership request cannot be cancelled here. Contact the front desk.', 409);
    }

    $cancel = $pdo->prepare(
        'UPDATE memberships SET status = \'CANCELLED\' WHERE id = :id AND member_id = :member_id AND status = \'PENDING\''
    );
    $cancel->execute(['id' => $membershipId, 'member_id' => $member['id']]);
    if ($cancel->rowCount() !== 1) {
        $pdo->rollBack();
        json_error('The request could not be cancelled because its status changed.', 409);
    }

    $pdo->commit();
    json_success(['membership_id' => $membershipId, 'status' => 'CANCELLED'], 'Membership request cancelled.');
} catch (Throwable $exception) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Member membership request cancellation failed: ' . $exception->getMessage());
    json_error('The membership request could not be cancelled right now.', 500);
}
