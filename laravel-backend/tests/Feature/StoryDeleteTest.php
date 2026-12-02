<?php

namespace Tests\Feature;

use App\Models\Post;
use App\Models\Story;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StoryDeleteTest extends TestCase
{
    use RefreshDatabase;

    public function test_owner_can_delete_own_story(): void
    {
        $owner = User::factory()->create();
        $story = Story::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'expires_at' => now()->addHours(20),
            'status' => 'published',
        ]);

        $response = $this->actingAs($owner, 'sanctum')
            ->deleteJson('/api/stories/'.$story->id);

        $response->assertOk()->assertJson(['ok' => true, 'id' => $story->id]);
        $this->assertDatabaseMissing('stories', ['id' => $story->id]);
    }

    public function test_owner_can_delete_story_shared_from_post(): void
    {
        $owner = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
        ]);
        $story = Story::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'shared_from_post_id' => $post->id,
            'expires_at' => now()->addHours(12),
            'status' => 'published',
        ]);

        $response = $this->actingAs($owner, 'sanctum')
            ->deleteJson('/api/stories/shared-from-post/'.$post->id);

        $response->assertOk()
            ->assertJson([
                'ok' => true,
                'id' => $story->id,
                'shared_from_post_id' => $post->id,
            ]);
        $this->assertDatabaseMissing('stories', ['id' => $story->id]);
    }

    public function test_other_user_cannot_delete_story(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $story = Story::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'expires_at' => now()->addHours(20),
            'status' => 'published',
        ]);

        $this->actingAs($other, 'sanctum')
            ->deleteJson('/api/stories/'.$story->id)
            ->assertStatus(404);

        $this->assertDatabaseHas('stories', ['id' => $story->id]);
    }
}
