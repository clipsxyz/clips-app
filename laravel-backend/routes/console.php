<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('posts:publish-scheduled')->everyMinute()->withoutOverlapping();
Schedule::command('fcm:prune')->weekly();
Schedule::command('gazetteer:prune-notifications')->daily();

// Manual `php artisan gazetteer:ingest-rss` still runs when this is false.
Schedule::command('gazetteer:ingest-rss --limit=25')
    ->everyThreeHours()
    ->withoutOverlapping()
    ->when(fn () => (bool) config('gazetteer_news.enabled'));

