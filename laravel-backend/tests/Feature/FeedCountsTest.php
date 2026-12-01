<?php

namespace Tests\Feature;

use App\Models\Post;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class FeedCountsTest extends TestCase
{
    use RefreshDatabase;

    public function test_feed_counts_returns_location_and_following_totals(): void
    {
        $viewer = User::factory()->create();
        $dublinAuthor = User::factory()->create([
            'location_local' => 'Dublin',
            'location_regional' => 'County Dublin',
            'location_national' => 'Ireland',
        ]);
        // Outside Ireland so Dublin-as-region needles (incl. "ireland") do not pull this author in.
        $followed = User::factory()->create([
            'location_local' => 'Madrid',
            'location_regional' => 'Community of Madrid',
            'location_national' => 'Spain',
            'location_iso2' => 'ES',
        ]);

        Post::factory()->forUser($dublinAuthor)->create([
            'status' => 'published',
            'is_reclipped' => false,
            'created_at' => now()->subHours(6),
        ]);
        Post::factory()->forUser($dublinAuthor)->create([
            'status' => 'published',
            'is_reclipped' => false,
            'created_at' => now()->subDays(3),
        ]);
        Post::factory()->forUser($followed)->create([
            'status' => 'published',
            'is_reclipped' => false,
            'created_at' => now()->subHours(2),
        ]);

        $viewer->following()->attach($followed->id, ['status' => 'accepted']);

        Sanctum::actingAs($viewer);

        $response = $this->postJson('/api/posts/feed-counts', [
            'scopes' => [
                ['id' => 'city', 'filter' => 'Dublin'],
                ['id' => 'following', 'filter' => 'Following'],
            ],
        ]);

        $response->assertOk()
            ->assertJsonPath('counts.city.count', 2)
            ->assertJsonPath('counts.city.new_count', 1)
            ->assertJsonPath('counts.following.count', 1)
            ->assertJsonPath('counts.following.new_count', 1);
    }

    public function test_following_count_is_zero_without_auth(): void
    {
        $this->postJson('/api/posts/feed-counts', [
            'scopes' => [
                ['id' => 'following', 'filter' => 'Following'],
            ],
        ])->assertOk()
            ->assertJsonPath('counts.following.count', 0)
            ->assertJsonPath('counts.following.new_count', 0);
    }
}
