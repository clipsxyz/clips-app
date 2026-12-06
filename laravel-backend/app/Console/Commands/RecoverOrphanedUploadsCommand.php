<?php

namespace App\Console\Commands;

use App\Models\Post;
use App\Models\Story;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;

/**
 * One-time recovery after a live SQLite wipe: re-attach orphaned files under
 * storage/app/public/uploads as published posts (+ Shorts for videos).
 * Does not delete or move any media files.
 */
class RecoverOrphanedUploadsCommand extends Command
{
    protected $signature = 'media:recover-orphaned-uploads
                            {--dry-run : Scan and report without writing rows}
                            {--force : Re-run even if recovery marker posts already exist}';

    protected $description = 'Create post/Short rows for orphaned uploads after a DB wipe (keeps files untouched)';

    public function handle(): int
    {
        $dry = (bool) $this->option('dry-run');
        $force = (bool) $this->option('force');

        // Default off: mass-attaching orphan uploads to Gavin@CA polluted the profile
        // with other people's media. Only run with --force when explicitly recovering.
        if (! $force) {
            $this->error('Refusing to run. This command invents posts from orphan files and must only be used with --force after an intentional recovery.');

            return self::FAILURE;
        }

        $users = $this->ensureAccounts();
        if ($users === []) {
            $this->error('No recovery accounts available.');

            return self::FAILURE;
        }

        $groups = $this->scanMediaGroups();
        $this->info('Found '.count($groups).' media groups under uploads/.');

        $postsCreated = 0;
        $storiesCreated = 0;
        $skipped = 0;

        foreach ($groups as $group) {
            $user = $users[0];
            $local = (string) ($user->location_local ?: 'Ojai');
            $regional = (string) ($user->location_regional ?: 'California');
            $national = (string) ($user->location_national ?: 'United States');
            $iso2 = (string) ($user->location_iso2 ?: 'US');
            $label = trim($local.', '.$national);

            $mediaPath = $group['media'];
            $thumbPath = $group['thumb'] ?? null;
            $mediaUrl = $this->publicUrl($mediaPath);
            $thumbUrl = $thumbPath ? $this->publicUrl($thumbPath) : null;

            if (Post::query()->where('media_url', $mediaUrl)->exists()) {
                $skipped++;
                continue;
            }

            $mtime = @filemtime($mediaPath) ?: time();
            $createdAt = date('Y-m-d H:i:s', $mtime);
            $isVideo = $group['type'] === 'video';

            if ($dry) {
                $postsCreated++;
                if ($isVideo) {
                    $storiesCreated++;
                }
                continue;
            }

            $post = new Post;
            $post->id = (string) Str::uuid();
            $post->user_id = $user->id;
            $post->user_handle = $user->handle;
            $post->text_content = '';
            $post->caption = '';
            $post->media_url = $mediaUrl;
            $post->media_type = $isVideo ? 'video' : 'image';
            $post->thumbnail_url = $thumbUrl;
            // Always the owner's passport — never invent Dublin/IE tags for CA media.
            $post->location_local = $local;
            $post->location_regional = $regional;
            $post->location_national = $national;
            $post->location_iso2 = $iso2;
            $post->location_label = $label;
            $post->status = 'published';
            $post->is_curated = false;
            $post->is_reclipped = false;
            $post->created_at = $createdAt;
            $post->updated_at = $createdAt;
            $post->save();
            $postsCreated++;

            if ($isVideo) {
                $story = new Story;
                $story->id = (string) Str::uuid();
                $story->user_id = $user->id;
                $story->user_handle = $user->handle;
                $story->media_url = $mediaUrl;
                $story->media_type = 'video';
                $story->video_poster_url = $thumbUrl;
                $story->text = '';
                $story->location = $label;
                $story->status = 'published';
                $story->audience = 'public';
                // Keep Shorts visible after recovery even if filemtime is old.
                $story->expires_at = now()->addHours(24);
                $story->created_at = $createdAt;
                $story->updated_at = $createdAt;
                $story->shared_from_post_id = $post->id;
                $story->shared_from_user_handle = $user->handle;
                $story->save();
                $storiesCreated++;
            }
        }

        $prefix = $dry ? '[dry-run] ' : '';
        $this->info("{$prefix}Restored posts: {$postsCreated}");
        $this->info("{$prefix}Restored Shorts: {$storiesCreated}");
        $this->info("{$prefix}Skipped existing media_url: {$skipped}");

        return self::SUCCESS;
    }

    /**
     * @return list<User>
     */
    private function ensureAccounts(): array
    {
        // Attribute recovered media to the real signed-in account only — no seed/demo users.
        $spec = [
            'handle' => 'Gavin@CA',
            'email' => 'barrylawlor321@gmail.com',
            'name' => 'Gavin',
            'local' => 'Los Angeles',
            'regional' => 'California',
            'national' => 'United States',
        ];

        $user = User::query()
            ->whereRaw('lower(handle) = ?', [strtolower($spec['handle'])])
            ->orWhereRaw('lower(email) = ?', [strtolower($spec['email'])])
            ->first();

        if (! $user) {
            $user = User::query()->create([
                'id' => (string) Str::uuid(),
                'username' => 'gavin_ca',
                'email' => $spec['email'],
                'password' => Hash::make('password123'),
                'display_name' => $spec['name'],
                'handle' => $spec['handle'],
                'location_local' => $spec['local'],
                'location_regional' => $spec['regional'],
                'location_national' => $spec['national'],
            ]);
            $this->line("Created account {$spec['handle']}");
        }

        return [$user];
    }

    /**
     * @return list<array{media: string, thumb: ?string, type: string, basename: string}>
     */
    private function scanMediaGroups(): array
    {
        $root = storage_path('app/public/uploads');
        if (! is_dir($root)) {
            return [];
        }

        /** @var array<string, array{videos: list<string>, images: list<string>}> $buckets */
        $buckets = [];
        $iterator = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($root, RecursiveDirectoryIterator::SKIP_DOTS)
        );

        foreach ($iterator as $file) {
            if (! $file->isFile()) {
                continue;
            }
            $path = $file->getPathname();
            $rel = str_replace('\\', '/', substr($path, strlen($root) + 1));
            if (str_starts_with($rel, 'avatars/')) {
                continue;
            }

            $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
            $name = $file->getFilename();
            $prefix = str_contains($name, '-') ? explode('-', $name, 2)[0] : pathinfo($name, PATHINFO_FILENAME);
            $parent = dirname($path);
            $key = $parent.'|'.$prefix;

            if (! isset($buckets[$key])) {
                $buckets[$key] = ['videos' => [], 'images' => []];
            }
            if (in_array($ext, ['mp4', 'mov', 'm4v', 'webm'], true)) {
                $buckets[$key]['videos'][] = $path;
            } elseif (in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif'], true)) {
                $buckets[$key]['images'][] = $path;
            }
        }

        $groups = [];
        foreach ($buckets as $bucket) {
            if ($bucket['videos'] !== []) {
                foreach ($bucket['videos'] as $video) {
                    $thumb = $bucket['images'][0] ?? null;
                    $groups[] = [
                        'media' => $video,
                        'thumb' => $thumb,
                        'type' => 'video',
                        'basename' => basename($video),
                        'mtime' => @filemtime($video) ?: 0,
                    ];
                }
                continue;
            }
            foreach ($bucket['images'] as $image) {
                $groups[] = [
                    'media' => $image,
                    'thumb' => null,
                    'type' => 'image',
                    'basename' => basename($image),
                    'mtime' => @filemtime($image) ?: 0,
                ];
            }
        }

        usort($groups, fn ($a, $b) => ($b['mtime'] <=> $a['mtime']));

        return $groups;
    }

    private function publicUrl(string $absolutePath): string
    {
        $root = storage_path('app/public');
        $rel = ltrim(str_replace('\\', '/', substr($absolutePath, strlen($root))), '/');

        // Relative /storage/... so the app can remap to the live API host.
        return '/storage/'.$rel;
    }
}
