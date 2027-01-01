<?php

namespace Tests\Feature;

use App\Models\Comment;
use App\Models\Post;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CommentControllerTest extends TestCase
{
    use RefreshDatabase;

    public function test_can_get_post_comments_empty(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create(['user_id' => $user->id, 'user_handle' => $user->handle]);

        $response = $this->actingAs($user, 'sanctum')
            ->getJson("/api/comments/post/{$post->id}");

        $response->assertStatus(200)
            ->assertJson([]);
    }

    public function test_can_add_comment_to_post(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create(['user_id' => $user->id, 'user_handle' => $user->handle]);

        $response = $this->actingAs($user, 'sanctum')
            ->postJson("/api/comments/post/{$post->id}", [
                'text' => 'First comment',
            ]);

        $response->assertStatus(201)
            ->assertJsonStructure(['id', 'post_id', 'user_id', 'user_handle', 'text_content'])
            ->assertJson([
                'text_content' => 'First comment',
                'user_id' => $user->id,
            ]);

        $this->assertDatabaseHas('comments', [
            'post_id' => $post->id,
            'user_id' => $user->id,
            'text_content' => 'First comment',
        ]);
    }

    public function test_can_add_reply_to_comment(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create(['user_id' => $user->id, 'user_handle' => $user->handle]);
        $parent = Comment::create([
            'post_id' => $post->id,
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'text_content' => 'Parent comment',
            'parent_id' => null,
        ]);

        $response = $this->actingAs($user, 'sanctum')
            ->postJson("/api/comments/reply/{$parent->id}", [
                'text' => 'A reply',
            ]);

        $response->assertStatus(201)
            ->assertJsonStructure(['id', 'post_id', 'parent_id', 'text_content'])
            ->assertJson([
                'parent_id' => $parent->id,
                'text_content' => 'A reply',
            ]);

        $this->assertDatabaseHas('comments', [
            'parent_id' => $parent->id,
            'text_content' => 'A reply',
        ]);
    }

    public function test_can_toggle_comment_like(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create(['user_id' => $user->id, 'user_handle' => $user->handle]);
        $comment = Comment::create([
            'post_id' => $post->id,
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'text_content' => 'A comment',
            'parent_id' => null,
        ]);

        $response = $this->actingAs($user, 'sanctum')
            ->postJson("/api/comments/{$comment->id}/like");

        $response->assertStatus(200)
            ->assertJson(['liked' => true]);

        $response2 = $this->actingAs($user, 'sanctum')
            ->postJson("/api/comments/{$comment->id}/like");

        $response2->assertStatus(200)
            ->assertJson(['liked' => false]);
    }

    public function test_add_comment_validates_text(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create(['user_id' => $user->id, 'user_handle' => $user->handle]);

        $response = $this->actingAs($user, 'sanctum')
            ->postJson("/api/comments/post/{$post->id}", []);

        $response->assertStatus(400)
            ->assertJsonStructure(['errors']);
    }

    public function test_author_can_delete_own_comment_and_count_updates(): void
    {
        $owner = User::factory()->create();
        $author = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'comments_count' => 1,
        ]);
        $comment = Comment::create([
            'post_id' => $post->id,
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'text_content' => 'Please delete me',
            'parent_id' => null,
        ]);

        $response = $this->actingAs($author, 'sanctum')
            ->deleteJson("/api/comments/{$comment->id}");

        $response->assertStatus(200)
            ->assertJson([
                'deleted' => true,
                'postId' => $post->id,
                'commentsCount' => 0,
            ]);

        $this->assertDatabaseMissing('comments', ['id' => $comment->id]);
        $this->assertSame(0, (int) $post->fresh()->comments_count);
    }

    public function test_post_owner_can_delete_someone_elses_comment(): void
    {
        $owner = User::factory()->create();
        $author = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'comments_count' => 1,
        ]);
        $comment = Comment::create([
            'post_id' => $post->id,
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'text_content' => 'Owner can remove this',
            'parent_id' => null,
        ]);

        $this->actingAs($owner, 'sanctum')
            ->deleteJson("/api/comments/{$comment->id}")
            ->assertStatus(200)
            ->assertJson(['deleted' => true, 'commentsCount' => 0]);

        $this->assertDatabaseMissing('comments', ['id' => $comment->id]);
    }

    public function test_stranger_cannot_delete_comment(): void
    {
        $owner = User::factory()->create();
        $author = User::factory()->create();
        $stranger = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $owner->id,
            'user_handle' => $owner->handle,
            'comments_count' => 1,
        ]);
        $comment = Comment::create([
            'post_id' => $post->id,
            'user_id' => $author->id,
            'user_handle' => $author->handle,
            'text_content' => 'Leave this',
            'parent_id' => null,
        ]);

        $this->actingAs($stranger, 'sanctum')
            ->deleteJson("/api/comments/{$comment->id}")
            ->assertStatus(403);

        $this->assertDatabaseHas('comments', ['id' => $comment->id]);
    }

    public function test_deleting_parent_comment_also_removes_replies(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'comments_count' => 2,
        ]);
        $parent = Comment::create([
            'post_id' => $post->id,
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'text_content' => 'Parent',
            'parent_id' => null,
            'replies_count' => 1,
        ]);
        $reply = Comment::create([
            'post_id' => $post->id,
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'text_content' => 'Reply',
            'parent_id' => $parent->id,
        ]);

        $this->actingAs($user, 'sanctum')
            ->deleteJson("/api/comments/{$parent->id}")
            ->assertStatus(200)
            ->assertJson(['deleted' => true, 'commentsCount' => 0]);

        $this->assertDatabaseMissing('comments', ['id' => $parent->id]);
        $this->assertDatabaseMissing('comments', ['id' => $reply->id]);
        $this->assertSame(0, (int) $post->fresh()->comments_count);
    }

    public function test_comment_list_count_matches_rows_when_stored_count_is_stale(): void
    {
        $user = User::factory()->create();
        $post = Post::factory()->create([
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'comments_count' => 2,
        ]);
        Comment::create([
            'post_id' => $post->id,
            'user_id' => $user->id,
            'user_handle' => $user->handle,
            'text_content' => 'Only one comment',
            'parent_id' => null,
        ]);

        $this->actingAs($user, 'sanctum')
            ->getJson("/api/comments/post/{$post->id}?paged=1")
            ->assertStatus(200)
            ->assertJsonPath('commentsCount', 1)
            ->assertJsonCount(1, 'items');

        $this->assertSame(1, (int) $post->fresh()->comments_count);
    }
}
