<?php
declare(strict_types=1);

/**
 * Provides one PDO connection per PHP request.
 * Connects to the Supabase PostgreSQL database through PDO.
 */
final class Database
{
    private static ?PDO $connection = null;
    private static bool $environmentLoaded = false;
    private static array $localEnvironment = [];

    private function __construct()
    {
    }

    public static function connection(): PDO
    {
        if (self::$connection instanceof PDO) {
            return self::$connection;
        }

        $databaseUrl = self::environmentValue('DATABASE_URL', '');
        $pgsql = self::environmentValue('PGSQL', '');
        $driver = strtolower(self::environmentValue('DATABASE_DRIVER', 'pgsql'));

        try {
            if ($driver !== 'pgsql') {
                throw new InvalidArgumentException('DATABASE_DRIVER must be pgsql.');
            }
            self::$connection = self::connectPostgres($databaseUrl !== '' ? $databaseUrl : $pgsql);

            self::$connection->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
            self::$connection->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
            // Supabase transaction-pooler connections require client-side prepare emulation.
            self::$connection->setAttribute(PDO::ATTR_EMULATE_PREPARES, true);
            self::$connection->setAttribute(PDO::ATTR_STRINGIFY_FETCHES, false);
            self::$connection->exec("SET TIME ZONE 'UTC'");
        } catch (PDOException $exception) {
            error_log('Database connection failed: ' . $exception->getMessage());
            throw new RuntimeException('Database connection is unavailable.', 0, $exception);
        }

        return self::$connection;
    }

    private static function connectPostgres(string $connectionString): PDO
    {
        if ($connectionString === '') {
            $host = self::environmentValue('PGHOST', '');
            $database = self::environmentValue('PGDATABASE', 'postgres');
            $username = self::environmentValue('PGUSER', 'postgres');
            $password = self::environmentValue('PGPASSWORD', '');
            $port = self::environmentValue('PGPORT', '5432');
            self::validatePort($port, 'PGPORT');
            if ($host === '' || $password === '') {
                throw new RuntimeException('Configure DATABASE_URL or PGHOST, PGDATABASE, PGUSER, PGPASSWORD, and PGPORT.');
            }

            $dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s;sslmode=require', $host, (int) $port, $database);
            return new PDO($dsn, $username, $password);
        }

        if (str_starts_with($connectionString, 'pgsql:')) {
            $dsn = rtrim($connectionString, ';');
            if (!preg_match('/(?:^|;)sslmode=/i', substr($dsn, strlen('pgsql:')))) {
                $dsn .= ';sslmode=require';
            }
            return new PDO($dsn);
        }

        if (!str_contains($connectionString, '://') && preg_match('/(?:^|\s|;)host=/i', $connectionString)) {
            $dsn = 'pgsql:' . rtrim($connectionString, ';');
            if (!preg_match('/(?:^|[;\s])sslmode=/i', substr($dsn, strlen('pgsql:')))) {
                $dsn .= ';sslmode=require';
            }
            return new PDO($dsn);
        }

        $parts = parse_url($connectionString);
        if (!is_array($parts) || !in_array(strtolower((string) ($parts['scheme'] ?? '')), ['postgres', 'postgresql'], true)) {
            throw new InvalidArgumentException('DATABASE_URL must be a PostgreSQL URL or PDO pgsql DSN.');
        }
        $host = (string) ($parts['host'] ?? '');
        $database = ltrim((string) ($parts['path'] ?? ''), '/');
        $username = rawurldecode((string) ($parts['user'] ?? ''));
        $password = rawurldecode((string) ($parts['pass'] ?? ''));
        $port = (string) ($parts['port'] ?? '5432');
        self::validatePort($port, 'DATABASE_URL port');
        if ($host === '' || $database === '' || $username === '' || $password === '') {
            throw new InvalidArgumentException('DATABASE_URL is missing a host, database, username, or password.');
        }

        $dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s;sslmode=require', $host, (int) $port, $database);
        return new PDO($dsn, $username, $password);
    }

    private static function validatePort(string $port, string $name): void
    {
        if (!ctype_digit($port) || (int) $port < 1 || (int) $port > 65535) {
            throw new InvalidArgumentException($name . ' must be a valid TCP port.');
        }
    }

    private static function environmentValue(string $key, string $default): string
    {
        self::loadLocalEnvironment();
        $value = getenv($key);
        if ($value !== false) {
            return $value;
        }
        return array_key_exists($key, self::$localEnvironment) ? self::$localEnvironment[$key] : $default;
    }

    /** Load a root .env file without replacing variables supplied by Apache or the shell. */
    private static function loadLocalEnvironment(): void
    {
        if (self::$environmentLoaded) {
            return;
        }
        self::$environmentLoaded = true;
        $envPath = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . '.env';
        if (!is_file($envPath) || !is_readable($envPath)) {
            return;
        }

        foreach (file($envPath, FILE_IGNORE_NEW_LINES) ?: [] as $line) {
            $line = trim($line);
            if ($line === '' || str_starts_with($line, '#')) {
                continue;
            }
            if (str_starts_with($line, 'export ')) {
                $line = substr($line, 7);
            }
            if (!preg_match('/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/', $line, $matches)) {
                continue;
            }
            $key = $matches[1];
            if (getenv($key) !== false) {
                continue;
            }
            $value = trim($matches[2]);
            if (strlen($value) >= 2 && (($value[0] === '"' && str_ends_with($value, '"'))
                || ($value[0] === "'" && str_ends_with($value, "'")))) {
                $quote = $value[0];
                $value = substr($value, 1, -1);
                if ($quote === '"') {
                    $value = stripcslashes($value);
                }
            } else {
                $value = preg_replace('/\s+#.*$/', '', $value) ?? $value;
            }
            self::$localEnvironment[$key] = $value;
        }
    }
}

/** Returns the shared PDO instance for convenient use by API endpoints. */
function db(): PDO
{
    return Database::connection();
}

/** Return the latest generated id from the named table's identity sequence. */
function db_last_insert_id(PDO $pdo, string $table): string|false
{
    $allowedTables = [
        'users', 'plans', 'memberships', 'attendance_logs', 'payments',
        'rooms', 'class_types', 'fitness_classes', 'class_bookings',
    ];
    if (!in_array($table, $allowedTables, true)) {
        throw new InvalidArgumentException('Unsupported table for generated id lookup.');
    }

    $query = $pdo->prepare(
        "SELECT currval(pg_get_serial_sequence(:table_name, 'id')::regclass)"
    );
    $query->execute(['table_name' => 'public.' . $table]);
    $value = $query->fetchColumn();
    return $value === false ? false : (string) $value;
}
