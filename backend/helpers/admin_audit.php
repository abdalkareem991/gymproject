<?php
declare(strict_types=1);

const ADMIN_AUDIT_DIRECTORY = __DIR__ . '/../storage';
const ADMIN_AUDIT_FILE = ADMIN_AUDIT_DIRECTORY . '/admin-audit.jsonl';

/** Store a compact administrator event without putting it in the application database. */
function admin_audit_record(int $actorId, string $action, ?int $targetId, string $targetName, array $details = []): void
{
    try {
        if (!is_dir(ADMIN_AUDIT_DIRECTORY) && !mkdir(ADMIN_AUDIT_DIRECTORY, 0750, true) && !is_dir(ADMIN_AUDIT_DIRECTORY)) {
            throw new RuntimeException('Administrator audit storage is unavailable.');
        }
        $entry = [
            'actor_id' => $actorId,
            'action' => $action,
            'target_id' => $targetId,
            'target_name' => mb_substr($targetName, 0, 150),
            'details' => $details,
            'created_at' => gmdate('c'),
        ];
        $line = json_encode($entry, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . PHP_EOL;
        $handle = fopen(ADMIN_AUDIT_FILE, 'ab');
        if ($handle === false) throw new RuntimeException('Administrator audit log cannot be opened.');
        try {
            if (!flock($handle, LOCK_EX) || fwrite($handle, $line) === false) {
                throw new RuntimeException('Administrator audit event could not be written.');
            }
            fflush($handle);
            flock($handle, LOCK_UN);
        } finally {
            fclose($handle);
        }
    } catch (Throwable $exception) {
        error_log('Administrator audit logging failed: ' . $exception->getMessage());
    }
}

/** Return the latest valid administrator events for the dashboard. */
function admin_audit_recent(int $limit = 20): array
{
    if (!is_file(ADMIN_AUDIT_FILE)) return [];
    $handle = @fopen(ADMIN_AUDIT_FILE, 'rb');
    if ($handle === false) return [];
    $entries = [];
    try {
        while (($line = fgets($handle)) !== false) {
            $entry = json_decode($line, true);
            if (is_array($entry) && isset($entry['action'], $entry['created_at'])) {
                $entries[] = $entry;
                if (count($entries) > max(1, $limit)) array_shift($entries);
            }
        }
    } finally {
        fclose($handle);
    }
    return array_reverse($entries);
}
