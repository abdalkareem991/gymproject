# Unit tests

Run the dependency-free unit suite with:

```sh
php tests/run.php
```

The suite covers pure validation and security helpers without opening a database connection. The XAMPP-provided PHPUnit command is obsolete and does not run on the installed PHP 8.2 runtime.

## Authentication integration tests

Start Apache (or the local PHP server) with the configured PostgreSQL database, then run:

```sh
php tests/integration-auth.php
```

The integration suite sends HTTP requests through the application and uses the configured PostgreSQL database. It creates a uniquely named temporary account and verifies that the account is removed at the end. Set `SMART_GYM_BASE_URL` if the project is served at a different local URL.

Run the broader gym operations flow with:

```sh
php tests/integration-operations.php
```

It provisions test users, creates a plan and membership, records a payment, checks reception visits, and confirms that active members can check in and book classes. All fixture records are deleted when the run ends.
