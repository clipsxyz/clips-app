<?php

namespace App\Console\Commands;

use App\Services\GazetteerRssIngestionService;
use Illuminate\Console\Command;

class IngestRssNewsCommand extends Command
{
    protected $signature = 'gazetteer:ingest-rss
        {--limit=10 : Maximum number of stories to import}
        {--countries= : Comma-separated ISO country codes for Google News feeds (e.g. IE,JP)}
        {--places= : Comma-separated place names for Google News geo feeds (e.g. California,Tokyo)}
        {--resolve-links : Resolve Google News wrappers on existing curated posts only}
        {--dry-run : Parse and classify items without writing posts}';

    protected $description = 'Import curated RSS or Atom stories into Gazetteer posts with AI summaries and location metadata.';

    public function handle(GazetteerRssIngestionService $ingestion): int
    {
        if ((bool) $this->option('resolve-links')) {
            $report = $ingestion->backfillPublisherArticleUrls((int) $this->option('limit'));
            $this->info(sprintf(
                'Resolved publisher URLs. scanned=%d updated=%d unchanged=%d',
                $report['scanned'],
                $report['updated'],
                $report['unchanged']
            ));

            return self::SUCCESS;
        }

        $countries = array_values(array_filter(array_map(
            static fn ($code) => strtoupper(trim((string) $code)),
            explode(',', (string) $this->option('countries'))
        )));
        $places = array_values(array_filter(array_map(
            static fn ($place) => trim((string) $place),
            explode(',', (string) $this->option('places'))
        )));

        $report = $ingestion->ingest([
            'limit' => (int) $this->option('limit'),
            'dry_run' => (bool) $this->option('dry-run'),
            'countries' => $countries,
            'places' => $places,
        ]);

        foreach ($report['items'] as $item) {
            $title = (string) ($item['title'] ?? 'Untitled story');
            $status = strtoupper((string) ($item['status'] ?? 'unknown'));
            $location = trim(implode(' / ', array_filter([
                (string) ($item['location_local'] ?? ''),
                (string) ($item['location_regional'] ?? ''),
                (string) ($item['location_national'] ?? $item['location_label'] ?? ''),
            ]))) ?: '-';
            $iso = (string) ($item['country_iso2'] ?? '');
            $confidence = (string) ($item['confidence'] ?? '');
            $mediaType = (string) ($item['media_type'] ?? 'none');
            $reason = (string) ($item['reason'] ?? '');
            $this->line(sprintf(
                '[%s] %s | location=%s%s%s | media=%s%s',
                $status,
                $title,
                $location,
                $iso !== '' ? " ({$iso})" : '',
                $confidence !== '' ? " confidence={$confidence}" : '',
                $mediaType,
                $reason !== '' ? " reason={$reason}" : ''
            ));
        }

        $this->info(sprintf(
            'RSS ingest complete. scanned=%d created=%d skipped=%d dry_run=%s',
            $report['scanned'],
            $report['created'],
            $report['skipped'],
            $report['dry_run'] ? 'yes' : 'no'
        ));

        return self::SUCCESS;
    }
}
