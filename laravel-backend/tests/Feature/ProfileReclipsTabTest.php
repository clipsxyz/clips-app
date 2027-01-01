<?php

namespace Tests\Feature;

use App\Models\Post;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProfileReclipsTabTest extends TestCase
{
    use RefreshDatabase;

    public function test_profile_reclips_tab_returns_original_posts_the_user_reclipped(): void
    {
        $author = User::factory()->create(['handle' => 'Barry@Dublin']);
        $viewer = User::factory()->create(['handle' => 'Gazetteer@Cork']);
        $original = Post::factory()->create([
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'media_type' => 'video',
            'reclips_count' => 0,
        ]);
        Post::factory()->create([
            'user_id' => $viewer->id,
            'user_handle' => $viewer->handle,
            'media_type' => 'image',
        ]);

        $this->actingAs($viewer, 'sanctum')
            ->postJson("/api/posts/{$original->id}/reclip")
            ->assertStatus(201);

        $response = $this->actingAs($viewer, 'sanctum')
            ->getJson('/api/users/' . $viewer->handle . '/posts?tab=reclips&postsLimit=20');

        $response->assertOk();
        $ids = collect($response->json('posts'))->pluck('id')->all();
        $this->assertSame([(string) $original->id], $ids);
        $this->assertFalse((bool) $response->json('posts.0.is_reclipped'));
    }

    public function test_profile_all_tab_still_hides_reclip_copies(): void
    {
        $author = User::factory()->create(['handle' => 'Barry@Dublin']);
        $viewer = User::factory()->create(['handle' => 'Gazetteer@Cork']);
        $original = Post::factory()->create([
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'reclips_count' => 0,
        ]);

        $this->actingAs($viewer, 'sanctum')
            ->postJson("/api/posts/{$original->id}/reclip")
            ->assertStatus(201);

        $response = $this->actingAs($viewer, 'sanctum')
            ->getJson('/api/users/' . $viewer->handle . '/posts?tab=all&postsLimit=20');

        $response->assertOk();
        $this->assertSame([], $response->json('posts'));
    }
}
