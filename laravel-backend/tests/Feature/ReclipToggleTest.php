<?php

namespace Tests\Feature;

use App\Models\Post;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReclipToggleTest extends TestCase
{
    use RefreshDatabase;

    public function test_viewer_can_reclip_then_unreclip_the_same_post(): void
    {
        $author = User::factory()->create(['handle' => 'Barry@Dublin']);
        $viewer = User::factory()->create(['handle' => 'Gazetteer@Cork']);
        $post = Post::factory()->create([
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'reclips_count' => 0,
        ]);

        $this->actingAs($viewer, 'sanctum')
            ->postJson("/api/posts/{$post->id}/reclip")
            ->assertStatus(201);

        $post->refresh();
        $this->assertSame(1, (int) $post->reclips_count);
        $this->assertTrue($viewer->reclips()->whereKey($post->id)->exists());
        $this->assertSame(1, Post::query()
            ->where('user_id', $viewer->id)
            ->where('original_post_id', $post->id)
            ->where('is_reclipped', true)
            ->count());

        $this->actingAs($viewer, 'sanctum')
            ->deleteJson("/api/posts/{$post->id}/reclip")
            ->assertOk()
            ->assertJsonPath('user_reclipped', false)
            ->assertJsonPath('reclips_count', 0);

        $post->refresh();
        $this->assertSame(0, (int) $post->reclips_count);
        $this->assertFalse($viewer->fresh()->reclips()->whereKey($post->id)->exists());
        $this->assertSame(0, Post::query()
            ->where('user_id', $viewer->id)
            ->where('original_post_id', $post->id)
            ->where('is_reclipped', true)
            ->count());
    }

    public function test_author_cannot_reclip_or_unreclip_their_own_post(): void
    {
        $author = User::factory()->create(['handle' => 'Barry@Dublin']);
        $post = Post::factory()->create([
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'reclips_count' => 0,
        ]);

        $this->actingAs($author, 'sanctum')
            ->postJson("/api/posts/{$post->id}/reclip")
            ->assertStatus(400)
            ->assertJsonPath('error', 'Cannot reclip your own post');

        $this->actingAs($author, 'sanctum')
            ->deleteJson("/api/posts/{$post->id}/reclip")
            ->assertStatus(400)
            ->assertJsonPath('error', 'Cannot reclip your own post');

        $post->refresh();
        $this->assertSame(0, (int) $post->reclips_count);
    }
}
