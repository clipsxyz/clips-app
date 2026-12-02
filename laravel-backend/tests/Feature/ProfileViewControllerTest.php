<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ProfileViewControllerTest extends TestCase
{
    use RefreshDatabase;

    public function test_records_view_when_both_enabled(): void
    {
        $viewer = User::factory()->create(['profile_views_enabled' => true]);
        $viewed = User::factory()->create(['profile_views_enabled' => true]);

        $response = $this->actingAs($viewer, 'sanctum')
            ->postJson('/api/users/'.$viewed->id.'/view');

        $response->assertStatus(200)->assertJson(['recorded' => true]);
        $this->assertDatabaseHas('profile_views', [
            'viewer_id' => $viewer->id,
            'viewed_user_id' => $viewed->id,
        ]);
    }

    public function test_skips_record_when_viewer_disabled(): void
    {
        $viewer = User::factory()->create(['profile_views_enabled' => false]);
        $viewed = User::factory()->create(['profile_views_enabled' => true]);

        $response = $this->actingAs($viewer, 'sanctum')
            ->postJson('/api/users/'.$viewed->id.'/view');

        $response->assertStatus(200)->assertJson(['recorded' => false]);
        $this->assertDatabaseMissing('profile_views', [
            'viewer_id' => $viewer->id,
            'viewed_user_id' => $viewed->id,
        ]);
    }

    public function test_lists_viewers_with_follow_status(): void
    {
        $owner = User::factory()->create(['profile_views_enabled' => true]);
        $viewer = User::factory()->create([
            'profile_views_enabled' => true,
            'handle' => 'Ava@galway',
            'display_name' => 'Ava',
        ]);
        DB::table('user_follows')->insert([
            'follower_id' => $owner->id,
            'following_id' => $viewer->id,
            'status' => 'accepted',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('profile_views')->insert([
            'viewer_id' => $viewer->id,
            'viewed_user_id' => $owner->id,
            'viewed_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $response = $this->actingAs($owner, 'sanctum')->getJson('/api/profile/views');

        $response->assertStatus(200)
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('viewers.0.handle', 'Ava@galway')
            ->assertJsonPath('viewers.0.is_following', true);
    }

    public function test_can_toggle_profile_views_setting(): void
    {
        $user = User::factory()->create(['profile_views_enabled' => true]);

        $response = $this->actingAs($user, 'sanctum')
            ->patchJson('/api/profile/views-settings', [
                'profile_views_enabled' => false,
            ]);

        $response->assertStatus(200)->assertJson(['profile_views_enabled' => false]);
        $this->assertDatabaseHas('users', [
            'id' => $user->id,
            'profile_views_enabled' => 0,
        ]);
    }
}
