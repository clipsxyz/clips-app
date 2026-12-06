<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication;

    protected function setUp(): void
    {
        parent::setUp();

        // Hard stop: RefreshDatabase / migrations must never touch database/database.sqlite.
        $connection = (string) config('database.default', '');
        $database = (string) config('database.connections.sqlite.database', '');
        $usingSqlite =
            $connection === 'sqlite'
            || (string) config('database.connections.'.$connection.'.driver', '') === 'sqlite';

        if ($usingSqlite && $database !== ':memory:') {
            throw new \RuntimeException(
                "Refusing to run tests against non-memory SQLite ({$database}). ".
                'phpunit.xml must keep DB_CONNECTION=sqlite and DB_DATABASE=:memory:.'
            );
        }
    }

    protected function tearDown(): void
    {
        parent::tearDown();
    }
}
