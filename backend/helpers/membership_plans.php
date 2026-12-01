<?php
declare(strict_types=1);

/** Return active membership plans in the shape consumed by member pages. */
function membership_available_plans(PDO $pdo): array
{
    $plans = $pdo->query(
        "SELECT id, name AS title, description, duration_days, price, currency, "
        . "CASE WHEN class_limit_type = 'MONTHLY' THEN max_classes END AS monthly_class_limit, "
        . "CASE WHEN class_limit_type = 'TERM' THEN max_classes END AS term_class_limit "
        . 'FROM plans WHERE is_active = TRUE ORDER BY duration_days, price'
    )->fetchAll();

    foreach ($plans as &$plan) {
        $plan['id'] = (int) $plan['id'];
        $plan['duration_days'] = (int) $plan['duration_days'];
        $plan['promo_label'] = $plan['duration_days'] === 90 ? 'FREE MONTH OFFER' : null;
        $plan['original_price'] = $plan['duration_days'] === 90
            ? number_format((float) $plan['price'] + 30, 2, '.', '')
            : null;
    }
    unset($plan);

    return $plans;
}
