<?php

namespace Tests\Unit;

use App\Models\Post;
use App\Services\LocationFeedRanker;
use Illuminate\Support\Collection;
use Tests\TestCase;

class LocationFeedRankerCuratedSpacingTest extends TestCase
{
    private function makePost(array $attrs): Post
    {
        $post = new Post();
        $post->forceFill($attrs);

        return $post;
    }

    public function test_deduplicates_and_spaces_curated_posts_behind_organic_posts(): void
    {
        $ranker = new LocationFeedRanker();

        $organic1 = $this->makePost([
            'id' => 'org-1',
            'user_handle' => 'KellyB@Manchester',
            'is_curated' => false,
            'source_type' => 'user',
            'caption' => 'Manchester morning clip',
        ]);
        $organic2 = $this->makePost([
            'id' => 'org-2',
            'user_handle' => 'KellyB@Manchester',
            'is_curated' => false,
            'source_type' => 'user',
            'caption' => 'Northern Quarter walk',
        ]);
        $digest1 = $this->makePost([
            'id' => 'dig-1',
            'user_handle' => 'GazetteerDigest',
            'is_curated' => true,
            'source_type' => 'rss',
            'source_url' => 'https://example.com/manchester-deals',
            'text_content' => "Manchester restaurant and bar deals: January 2027\n\nDetails here.",
        ]);
        $digest1Dup = $this->makePost([
            'id' => 'dig-2',
            'user_handle' => 'GazetteerDigest',
            'is_curated' => true,
            'source_type' => 'rss',
            'source_url' => 'https://example.com/manchester-deals',
            'text_content' => "Manchester restaurant and bar deals: January 2027\n\nDuplicate row.",
        ]);
        $digest2 = $this->makePost([
            'id' => 'dig-3',
            'user_handle' => 'GazetteerDigest',
            'is_curated' => true,
            'source_type' => 'rss',
            'source_url' => 'https://example.com/tube-strikes',
            'text_content' => "When are the next Tube strikes?\n\nLatest London dates.",
        ]);

        $ranked = $ranker->capAndSpaceCuratedPosts(
            new Collection([$digest1, $organic1, $digest1Dup, $organic2, $digest2])
        );

        $this->assertSame(['org-1', 'org-2', 'dig-1'], $ranked->pluck('id')->all());
    }

    public function test_caps_curated_only_feeds_to_three_unique_items(): void
    {
        $ranker = new LocationFeedRanker();

        $items = new Collection([
            $this->makePost(['id' => 'd1', 'user_handle' => 'GazetteerDigest', 'is_curated' => true, 'source_type' => 'rss', 'text_content' => "Headline A\nBody"]),
            $this->makePost(['id' => 'd2', 'user_handle' => 'GazetteerDigest', 'is_curated' => true, 'source_type' => 'rss', 'text_content' => "Headline A\nBody 2"]),
            $this->makePost(['id' => 'd3', 'user_handle' => 'GazetteerDigest', 'is_curated' => true, 'source_type' => 'rss', 'text_content' => "Headline B\nBody"]),
            $this->makePost(['id' => 'd4', 'user_handle' => 'GazetteerDigest', 'is_curated' => true, 'source_type' => 'rss', 'text_content' => "Headline C\nBody"]),
            $this->makePost(['id' => 'd5', 'user_handle' => 'GazetteerDigest', 'is_curated' => true, 'source_type' => 'rss', 'text_content' => "Headline D\nBody"]),
        ]);

        $ranked = $ranker->capAndSpaceCuratedPosts($items);

        $this->assertSame(['d1', 'd3', 'd4'], $ranked->pluck('id')->all());
    }
}
