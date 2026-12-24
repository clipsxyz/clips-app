<?php

namespace Tests\Feature;

use App\Models\Post;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProfilePlacePostTest extends TestCase
{
    use RefreshDatabase;

    public function test_owner_can_save_post_place_to_traveled_and_profile_exposes_cover(): void
    {
        $owner = User::factory()->create([
            'is_private' => false,
            'places_traveled' => ['Dublin'],
        ]);
        $post = Post::factory()->forUser($owner)->create([
            'location_label' => 'Howth',
            'thumbnail_url' => 'https://cdn.example/howth.jpg',
            'media_type' => 'image',
        ]);

        $save = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'traveled',
            ]);

        $save->assertOk()
            ->assertJsonPath('saved', true)
            ->assertJsonPath('list', 'traveled')
            ->assertJsonPath('place_name', 'Howth');
        $this->assertSame(['Howth', 'Dublin'], $save->json('places_traveled'));

        $viewer = User::factory()->create();
        $profile = $this->actingAs($viewer, 'sanctum')
            ->getJson('/api/users/'.$owner->handle.'?userId='.$viewer->id);

        $profile->assertOk()
            ->assertJsonPath('place_covers.traveled.Howth.post_id', $post->id);
        $this->assertNotEmpty($profile->json('place_covers.traveled.Howth.thumbnail_url'));
    }

    public function test_video_post_cover_includes_playback_url(): void
    {
        $owner = User::factory()->create([
            'is_private' => false,
            'places_traveled' => [],
        ]);
        $post = Post::factory()->forUser($owner)->video()->create([
            'location_label' => 'Howth',
            'thumbnail_url' => 'https://cdn.example/howth.jpg',
            'media_url' => 'https://cdn.example/howth.mp4',
        ]);

        $save = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'traveled',
            ]);

        $save->assertOk()
            ->assertJsonPath('saved', true)
            ->assertJsonPath('media_type', 'video')
            ->assertJsonPath('place_covers.traveled.Howth.media_type', 'video');
        $this->assertNotEmpty($save->json('video_url'));
        $this->assertNotEmpty($save->json('place_covers.traveled.Howth.video_url'));
    }

    public function test_saving_same_list_again_unsaves_link_and_keeps_place(): void
    {
        $owner = User::factory()->create(['places_traveled' => ['Howth']]);
        $post = Post::factory()->forUser($owner)->create([
            'location_label' => 'Howth',
            'thumbnail_url' => 'https://cdn.example/howth.jpg',
        ]);

        $this->actingAs($owner, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'traveled',
            ])
            ->assertOk()
            ->assertJsonPath('saved', true);

        $unsave = $this->actingAs($owner, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'traveled',
            ]);

        $unsave->assertOk()->assertJsonPath('saved', false);
        $this->assertContains('Howth', $unsave->json('places_traveled'));
        $this->assertArrayNotHasKey('Howth', $unsave->json('place_covers.traveled') ?? []);
    }

    public function test_non_owner_cannot_save_someone_elses_post(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $post = Post::factory()->forUser($owner)->create([
            'location_label' => 'Paris',
        ]);

        $this->actingAs($other, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'favourites',
            ])
            ->assertStatus(403);
    }

    public function test_post_without_location_is_rejected(): void
    {
        $owner = User::factory()->create();
        $post = Post::factory()->forUser($owner)->create([
            'location_label' => '',
            'venue' => null,
            'landmark' => null,
            'location_local' => null,
        ]);

        $this->actingAs($owner, 'sanctum')
            ->postJson('/api/profile/places/from-post', [
                'post_id' => $post->id,
                'list' => 'traveled',
            ])
            ->assertStatus(422);
    }
}
