<?php

namespace Tests\Unit;

use App\Models\LocationAlert;
use App\Models\Notification;
use App\Models\Post;
use App\Models\User;
use App\Services\LocationAlertPushService;
use App\Services\PushNotificationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class LocationAlertPushServiceTest extends TestCase
{
    use RefreshDatabase;

    public function test_madison_square_garden_post_matches_truncated_square_garden_alert(): void
    {
        $watcher = User::factory()->create();
        LocationAlert::query()->create([
            'id' => (string) Str::uuid(),
            'user_id' => $watcher->id,
            'location_key' => 'landmark:Square Garden',
            'location_label' => 'Square Garden',
            'notified_at' => null,
        ]);

        $push = Mockery::mock(PushNotificationService::class);
        $push->shouldReceive('sendToUser')
            ->once()
            ->withArgs(function (string $userId, string $title, string $body, array $data) use ($watcher) {
                return $userId === (string) $watcher->id
                    && str_contains($body, 'Madison Square Gardens')
                    && ($data['location'] ?? null) === 'Madison Square Gardens'
                    && ($data['filterType'] ?? null) === 'landmark'
                    && ! str_contains((string) ($data['location'] ?? ''), ':')
                    && isset($data['postId']);
            });
        $this->app->instance(PushNotificationService::class, $push);

        $poster = User::factory()->create();
        // Post::created dispatches LocationAlertPushService via the container.
        Post::factory()->create([
            'user_id' => $poster->id,
            'user_handle' => $poster->handle,
            'venue' => 'Madison square Gardens',
            'location_label' => 'Old Cabra Road, County Dublin, Ireland',
            'status' => 'published',
        ]);

        $this->assertNotNull(LocationAlert::query()->where('user_id', $watcher->id)->value('notified_at'));
        $this->assertDatabaseHas('notifications', [
            'user_id' => $watcher->id,
            'type' => 'location_alert',
        ]);
        $this->assertNotNull(
            Notification::query()->where('user_id', $watcher->id)->where('type', 'location_alert')->value('post_id')
        );
    }

    public function test_rss_digest_posts_do_not_consume_alerts(): void
    {
        $watcher = User::factory()->create();
        LocationAlert::query()->create([
            'id' => (string) Str::uuid(),
            'user_id' => $watcher->id,
            'location_key' => 'landmark:White House',
            'location_label' => 'White House',
            'notified_at' => null,
        ]);

        $push = Mockery::mock(PushNotificationService::class);
        $push->shouldReceive('sendToUser')->never();
        $this->app->instance(PushNotificationService::class, $push);

        $poster = User::factory()->create(['handle' => 'GazetteerDigest']);
        Post::factory()->create([
            'user_id' => $poster->id,
            'user_handle' => 'GazetteerDigest',
            'landmark' => 'White House',
            'source_type' => 'rss',
            'is_curated' => true,
            'status' => 'published',
        ]);

        $this->assertNull(LocationAlert::query()->where('user_id', $watcher->id)->value('notified_at'));
        $this->assertSame(0, Notification::query()->where('user_id', $watcher->id)->where('type', 'location_alert')->count());
    }

    public function test_exact_venue_key_still_matches(): void
    {
        $watcher = User::factory()->create();
        LocationAlert::query()->create([
            'id' => (string) Str::uuid(),
            'user_id' => $watcher->id,
            'location_key' => 'venue:Madison Square Garden',
            'location_label' => 'Madison Square Garden',
            'notified_at' => null,
        ]);

        $push = Mockery::mock(PushNotificationService::class);
        $push->shouldReceive('sendToUser')->once();
        $this->app->instance(PushNotificationService::class, $push);

        $poster = User::factory()->create();
        Post::factory()->create([
            'user_id' => $poster->id,
            'user_handle' => $poster->handle,
            'venue' => 'Madison Square Garden',
            'status' => 'published',
        ]);

        $this->assertNotNull(LocationAlert::query()->where('user_id', $watcher->id)->value('notified_at'));
    }
}
