<?php

namespace App\Console\Commands;

use App\Models\Post;
use App\Models\User;
use App\Support\LocationHierarchy;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Schema;

/**
 * Backfill users + curated posts to canonical long_name + iso2 locations.
 * Does not delete or wipe posts.
 */
class NormalizeLocationDataCommand extends Command
{
    protected $signature = 'gazetteer:normalize-locations {--dry-run : Preview without writing}';

    protected $description = 'Normalize user and curated post locations to canonical names + iso2';

    public function handle(): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $usersUpdated = 0;
        $postsUpdated = 0;

        User::query()->orderBy('id')->chunkById(100, function ($users) use ($dryRun, &$usersUpdated) {
            foreach ($users as $user) {
                $normalized = LocationHierarchy::normalizeLocation(
                    $user->location_local,
                    $user->location_regional,
                    $user->location_national,
                    Schema::hasColumn('users', 'location_iso2') ? ($user->location_iso2 ?? null) : null
                );
                $dirty = $normalized['local'] !== $user->location_local
                    || $normalized['regional'] !== $user->location_regional
                    || $normalized['national'] !== $user->location_national
                    || (Schema::hasColumn('users', 'location_iso2')
                        && ($normalized['iso2'] !== ($user->location_iso2 ?? null)));
                if (! $dirty) {
                    continue;
                }
                $usersUpdated++;
                if ($dryRun) {
                    $this->line(sprintf(
                        '[dry-run] user %s: %s / %s / %s / %s',
                        $user->handle,
                        $normalized['local'] ?? '—',
                        $normalized['regional'] ?? '—',
                        $normalized['national'] ?? '—',
                        $normalized['iso2'] ?? '—'
                    ));

                    continue;
                }
                $user->location_local = $normalized['local'];
                $user->location_regional = $normalized['regional'];
                $user->location_national = $normalized['national'];
                if (Schema::hasColumn('users', 'location_iso2')) {
                    $user->location_iso2 = $normalized['iso2'];
                }
                $user->save();
            }
        });

        Post::query()
            ->where('is_curated', true)
            ->orderBy('id')
            ->chunkById(100, function ($posts) use ($dryRun, &$postsUpdated) {
                foreach ($posts as $post) {
                    $metaIso = is_array($post->source_metadata)
                        ? ($post->source_metadata['event_country_iso2'] ?? null)
                        : null;
                    $normalized = LocationHierarchy::normalizeLocation(
                        $post->location_local,
                        $post->location_regional,
                        $post->location_national,
                        Schema::hasColumn('posts', 'location_iso2')
                            ? ($post->location_iso2 ?? $metaIso)
                            : $metaIso
                    );
                    $dirty = $normalized['local'] !== $post->location_local
                        || $normalized['regional'] !== $post->location_regional
                        || $normalized['national'] !== $post->location_national
                        || (Schema::hasColumn('posts', 'location_iso2')
                            && ($normalized['iso2'] !== ($post->location_iso2 ?? null)));
                    if (! $dirty) {
                        continue;
                    }
                    $postsUpdated++;
                    if ($dryRun) {
                        $this->line(sprintf(
                            '[dry-run] post %s: %s / %s / %s / %s',
                            $post->id,
                            $normalized['local'] ?? '—',
                            $normalized['regional'] ?? '—',
                            $normalized['national'] ?? '—',
                            $normalized['iso2'] ?? '—'
                        ));

                        continue;
                    }
                    $post->location_local = $normalized['local'];
                    $post->location_regional = $normalized['regional'];
                    $post->location_national = $normalized['national'];
                    if (Schema::hasColumn('posts', 'location_iso2')) {
                        $post->location_iso2 = $normalized['iso2'];
                    }
                    $meta = is_array($post->source_metadata) ? $post->source_metadata : [];
                    $meta['event_country_iso2'] = $normalized['iso2'];
                    $post->source_metadata = $meta;
                    $post->save();
                }
            });

        $this->info(($dryRun ? 'Dry-run: would update ' : 'Updated ').
            "{$usersUpdated} users and {$postsUpdated} curated posts.");

        return self::SUCCESS;
    }
}
