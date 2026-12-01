<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class FetchLocalNewsPosts extends Command
{
    protected $signature = 'gazetteer:fetch-news {--limit=10} {--dry-run}';

    protected $description = 'Deprecated alias for gazetteer:ingest-rss.';

    public function handle(): int
    {
        $this->warn('gazetteer:fetch-news is deprecated. Running gazetteer:ingest-rss instead.');

        return (int) $this->call('gazetteer:ingest-rss', [
            '--limit' => (int) $this->option('limit'),
            '--dry-run' => (bool) $this->option('dry-run'),
        ]);
    }
}
