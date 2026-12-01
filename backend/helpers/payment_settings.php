<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

/** Return safe defaults because the Supabase database intentionally has no settings table. */
function payment_settings_load(?PDO $pdo = null): array
{
    return [
        'cash_enabled' => true,
        'bank_transfer_enabled' => true,
        'online_enabled' => false,
        'currency' => 'JOD',
        'gateway_provider' => null,
        'gateway_configured' => false,
    ];
}

/** Return payment methods enabled for manual collection. */
function payment_settings_methods(array $settings): array
{
    $methods = [];
    if ($settings['cash_enabled']) {
        $methods[] = 'CASH';
    }
    if ($settings['bank_transfer_enabled']) {
        $methods[] = 'BANK_TRANSFER';
    }
    return $methods;
}

/** Check the configured allowlist before recording a manual payment. */
function payment_method_is_enabled(string $method, ?PDO $pdo = null): bool
{
    return in_array($method, payment_settings_methods(payment_settings_load($pdo)), true);
}

/** Translate the UI payment method into the value allowed by Supabase. */
function payment_database_method(string $method): string
{
    return $method === 'BANK_TRANSFER' ? 'TRANSFER' : $method;
}

/** Translate the stored method into the stable API value used by the interface. */
function payment_api_method(string $method): string
{
    return $method === 'TRANSFER' ? 'BANK_TRANSFER' : $method;
}

/** Online checkout is disabled because its checkout table is intentionally omitted. */
function payment_membership_has_pending_checkout(int $membershipId, ?PDO $pdo = null): bool
{
    return false;
}
