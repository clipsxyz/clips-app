<?php

namespace Tests\Feature;

use App\Models\Story;
use App\Models\StoryReport;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class StoryReportTest extends TestCase
{
    use RefreshDatabase;

    public function test_report_stores_the_reason_and_follow_up_answers(): void
    {
        $reporter = User::factory()->create();
        $author = User::factory()->create();
        $story = Story::factory()->forUser($author)->create();
        Sanctum::actingAs($reporter);

        $this->postJson("/api/stories/{$story->id}/report", [
            'reason' => 'harassment',
            'details' => "Who is this targeting?: Me\nHow is it harassment?: Threats",
            'answers' => [
                ['question' => 'Who is this targeting?', 'answer' => 'Me', 'choiceId' => 'me'],
                ['question' => 'How is it harassment?', 'answer' => 'Threats', 'choiceId' => 'threats'],
            ],
        ])->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('status', 'pending');

        $row = StoryReport::query()->first();
        $this->assertNotNull($row);
        $this->assertSame($reporter->id, $row->reporter_user_id);
        $this->assertNotSame($author->id, $row->reporter_user_id);
        $this->assertSame('harassment', $row->reason);
        $this->assertSame('pending', $row->status);
        $this->assertSame('Threats', $row->answers[1]['answer']);

        $this->postJson("/api/stories/{$story->id}/report", [
            'reason' => 'spam',
            'answers' => [
                ['question' => 'What kind of spam is this?', 'answer' => 'Repetitive posting', 'choiceId' => 'repetitive'],
            ],
        ])->assertOk();

        $this->assertSame(1, StoryReport::query()->count());
        $this->assertSame('spam', $row->fresh()->reason);
    }
}
