<?php

namespace Tests\Feature;

use App\Models\Post;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class IngestRssNewsCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_dry_run_classifies_without_creating_posts(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'dublin',
            'label' => 'Dublin Feed',
            'url' => 'https://example.com/dublin.xml',
            'publisher' => 'Example News',
            'location_hint' => 'Dublin, Ireland',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/dublin.xml' => Http::response($this->rssFeedXml(), 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'A concise original summary of the Dublin story.',
                            'location_label' => 'Dublin, Ireland',
                            'location_local' => 'Dublin',
                            'location_regional' => 'Dublin',
                            'location_national' => 'Ireland',
                            'country_iso2' => 'IE',
                            'confidence' => 'high',
                            'publisher' => 'Example News',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--dry-run' => true, '--limit' => 1])
            ->assertExitCode(0);

        $this->assertDatabaseCount('posts', 0);
        $this->assertDatabaseCount('users', 0);
    }

    public function test_it_imports_curated_posts_and_skips_duplicate_guid_or_url(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'dublin',
            'label' => 'Dublin Feed',
            'url' => 'https://example.com/dublin.xml',
            'publisher' => 'Example News',
            'location_hint' => 'Dublin, Ireland',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/dublin.xml' => Http::response($this->rssFeedXml(), 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'A concise original summary of the Dublin story.',
                            'location_label' => 'Dublin, Ireland',
                            'location_local' => 'Dublin',
                            'location_regional' => 'Dublin',
                            'location_national' => 'Ireland',
                            'country_iso2' => 'IE',
                            'confidence' => 'high',
                            'publisher' => 'Example News',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 2])->assertExitCode(0);
        $this->artisan('gazetteer:ingest-rss', ['--limit' => 2])->assertExitCode(0);

        $this->assertDatabaseCount('posts', 1);
        $post = Post::query()->firstOrFail();
        $this->assertSame('rss', $post->source_type);
        $this->assertTrue((bool) $post->is_curated);
        $this->assertSame('https://publisher.example/story-1', $post->source_url);
        $this->assertSame('https://publisher.example/story-1', $post->link_url);
        $this->assertSame('Example News', $post->source_publisher);
        $this->assertSame('image', $post->media_type);
        $this->assertStringContainsString('Dublin transport update', (string) $post->caption);
        $this->assertStringContainsString("\n\n", (string) $post->caption);
        $this->assertSame($post->caption, $post->text_content);
        $this->assertSame('https://cdn.example/story-1.jpg', $post->media_url);
        $this->assertSame('https://cdn.example/story-1-thumb.jpg', $post->thumbnail_url);
        $this->assertIsArray($post->media_items);
        $this->assertSame('image', $post->media_items[0]['type'] ?? null);
        $this->assertSame(
            "Dublin transport update\n\nA concise original summary of the Dublin story.",
            $post->caption
        );
        $this->assertSame($post->caption, $post->text_content);
    }

    public function test_it_skips_cross_feed_duplicate_title_before_llm(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'dublin',
            'label' => 'Dublin Feed',
            'url' => 'https://example.com/dup.xml',
            'publisher' => 'Example News',
            'location_hint' => 'Dublin, Ireland',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/dup.xml' => Http::response(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Dup Feed</title>
    <item>
      <title>Dublin transport update - Example News</title>
      <link>https://publisher.example/story-1?utm_campaign=a</link>
      <guid>guid-a</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description>Traffic changes are planned across the city centre this week for Dublin buses.</description>
    </item>
    <item>
      <title>Dublin transport update</title>
      <link>https://publisher.example/story-1?utm_campaign=b</link>
      <guid>guid-b</guid>
      <pubDate>Sun, 29 Nov 2026 13:05:00 GMT</pubDate>
      <description>Traffic changes are planned across the city centre this week for Dublin buses.</description>
    </item>
  </channel>
</rss>
XML, 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'A concise original summary of the Dublin story.',
                            'location_label' => 'Dublin, Ireland',
                            'location_local' => 'Dublin',
                            'location_regional' => 'Dublin',
                            'location_national' => 'Ireland',
                            'country_iso2' => 'IE',
                            'confidence' => 'high',
                            'publisher' => 'Example News',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 2])->assertExitCode(0);

        $this->assertDatabaseCount('posts', 1);
        $llmCalls = collect(Http::recorded())
            ->filter(fn (array $pair) => str_contains($pair[0]->url(), 'llm.example.test'))
            ->count();
        $this->assertSame(1, $llmCalls, 'Duplicate title/url should not call the LLM twice');
    }

    public function test_google_news_rss_url_helper_builds_country_feeds(): void
    {
        $this->assertSame(
            'https://news.google.com/rss/headlines/section/geo/Ireland?hl=en-US&gl=US&ceid=US:en',
            \App\Services\GazetteerRssIngestionService::googleNewsRssUrl('IE')
        );
        $this->assertSame(
            'https://news.google.com/rss/headlines/section/geo/Japan?hl=en-US&gl=US&ceid=US:en',
            \App\Services\GazetteerRssIngestionService::googleNewsRssUrl('jp')
        );
        $this->assertSame(
            'https://news.google.com/rss/search?q=%22Japan%22%20when%3A2d&hl=en-US&gl=US&ceid=US:en',
            \App\Services\GazetteerRssIngestionService::googleNewsSearchRssUrl('Japan')
        );

        $feeds = \App\Services\GazetteerRssIngestionService::googleNewsFeedsForCountries(['IE', 'JP']);
        $this->assertCount(2, $feeds);
        $this->assertSame('Ireland', $feeds[0]['location_hint']);
        $this->assertSame('Japan', $feeds[1]['location_hint']);
        $this->assertStringContainsString('/geo/Japan', $feeds[1]['url']);
        $this->assertStringContainsString('rss/search?q=%22Japan%22', $feeds[1]['fallback_url']);
    }

    public function test_it_strips_publisher_and_keeps_only_matching_target_country(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'google-news-jp',
            'label' => 'Google News Japan',
            'url' => 'https://example.com/jp.xml',
            'publisher' => 'Google News',
            'location_hint' => 'Japan',
            'country_iso' => 'JP',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/jp.xml' => Http::response(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News Japan</title>
    <item>
      <title>5.0 magnitude quake near Manhattan Beach - ABC7 Los Angeles</title>
      <link>https://publisher.example/quake-1</link>
      <guid>quake-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description>A quake struck near Manhattan Beach in Southern California.</description>
    </item>
    <item>
      <title>Tokyo subway delays after morning rush - NHK</title>
      <link>https://publisher.example/tokyo-1</link>
      <guid>tokyo-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 14:00:00 GMT</pubDate>
      <description>Commuters in Tokyo faced subway delays after a signalling issue.</description>
    </item>
  </channel>
</rss>
XML, 200),
            'https://llm.example.test/*' => Http::sequence()
                ->push([
                    'choices' => [[
                        'message' => [
                            'content' => json_encode([
                                'summary' => 'A magnitude 5.0 earthquake struck near Manhattan Beach, rattling communities across the Los Angeles area and prompting residents to check for damage as aftershocks continued.',
                                'location_label' => 'Los Angeles, United States',
                                'location_local' => 'Los Angeles',
                                'location_regional' => 'California',
                                'location_national' => 'United States',
                                'country_iso2' => 'US',
                                'latitude' => 33.8847,
                                'longitude' => -118.4109,
                                'confidence' => 'high',
                                'publisher' => 'ABC7 Los Angeles',
                            ]),
                        ],
                    ]],
                ], 200)
                ->push([
                    'choices' => [[
                        'message' => [
                            'content' => json_encode([
                                'summary' => 'Tokyo commuters faced subway delays after a signalling fault during the morning rush, with operators urging passengers to allow extra travel time across central lines.',
                                'location_label' => 'Tokyo, Japan',
                                'location_local' => 'Tokyo',
                                'location_regional' => 'Tokyo',
                                'location_national' => 'Japan',
                                'country_iso2' => 'JP',
                                'latitude' => 35.6762,
                                'longitude' => 139.6503,
                                'confidence' => 'high',
                                'publisher' => 'NHK',
                            ]),
                        ],
                    ]],
                ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 1])->assertExitCode(0);

        $this->assertDatabaseCount('posts', 1);
        $post = Post::query()->firstOrFail();
        $this->assertStringStartsWith("Tokyo subway delays after morning rush\n\n", (string) $post->caption);
        $this->assertStringNotContainsString('NHK', (string) $post->source_title);
        $this->assertSame('Tokyo subway delays after morning rush', $post->source_title);
        $this->assertSame('Japan', $post->location_national);
        $this->assertSame('Tokyo', $post->location_local);
    }

    public function test_it_resolves_google_news_links_from_description_html(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'google-news-ie',
            'label' => 'Google News Ireland',
            'url' => 'https://example.com/gn.xml',
            'publisher' => 'Google News',
            'location_hint' => 'Ireland',
            'country_iso' => 'IE',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/gn.xml' => Http::response(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News Ireland</title>
    <item>
      <title>Dublin tram upgrade begins - RTÉ</title>
      <link>https://news.google.com/rss/articles/CBMiTESTTOKEN?oc=5</link>
      <guid>gn-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description><![CDATA[<a href="https://www.rte.ie/news/dublin-tram">rte.ie</a>&nbsp;&nbsp;<font color="#6f6f6f">RTÉ</font>]]></description>
    </item>
  </channel>
</rss>
XML, 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'Dublin tram upgrades began this week with temporary diversions expected around the city centre during construction.',
                            'location_label' => 'Dublin, Ireland',
                            'location_local' => 'Dublin',
                            'location_regional' => 'Dublin',
                            'location_national' => 'Ireland',
                            'country_iso2' => 'IE',
                            'confidence' => 'high',
                            'publisher' => 'RTÉ',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 1])->assertExitCode(0);

        $post = Post::query()->firstOrFail();
        $this->assertSame('https://www.rte.ie/news/dublin-tram', $post->source_url);
        $this->assertSame('https://www.rte.ie/news/dublin-tram', $post->link_url);
        $this->assertSame('https://www.rte.ie/news/dublin-tram', $post->link_preview['url'] ?? null);
    }

    public function test_resolve_publisher_article_url_uses_batchexecute(): void
    {
        Http::fake([
            'https://news.google.com/rss/articles/CBMiFakeArticleId*' => Http::response(
                '<div data-n-a-id="CBMiFakeArticleId" data-n-a-ts="1710000000" data-n-a-sg="signature123"></div>',
                200
            ),
            'https://news.google.com/_/DotsSplashUi/data/batchexecute*' => Http::response(
                ")]}'\n\n".json_encode([['wrb.fr', 'Fbv4je', json_encode(['garturlres', 'https://www.irishtimes.com/news/story-1']), null, null, null, 'generic']]),
                200
            ),
        ]);

        $service = app(\App\Services\GazetteerRssIngestionService::class);
        $resolved = $service->resolvePublisherArticleUrl(
            'https://news.google.com/rss/articles/CBMiFakeArticleId?oc=5'
        );
        $this->assertSame('https://www.irishtimes.com/news/story-1', $resolved);
    }

    public function test_resolve_publisher_article_url_falls_back_to_feed_url(): void
    {
        Http::fake([
            'https://news.google.com/*' => Http::response('no signatures here', 200),
        ]);

        $service = app(\App\Services\GazetteerRssIngestionService::class);
        $googleUrl = 'https://news.google.com/rss/articles/CBMiNoSigToken?oc=5';
        $fallback = $service->resolvePublisherArticleUrl($googleUrl);
        $this->assertSame('https://news.google.com/rss/articles/CBMiNoSigToken?oc=5', $fallback);
    }

    public function test_youtube_watch_enclosures_become_image_cards_with_link_url(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'youtube-ish',
            'label' => 'Watch Feed',
            'url' => 'https://example.com/youtube.xml',
            'publisher' => 'Watch News',
            'location_hint' => 'World',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/youtube.xml' => Http::response(<<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Watch Feed</title>
    <item>
      <title>Briefing on YouTube</title>
      <link>https://www.youtube.com/watch?v=abc123</link>
      <guid>yt-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description>A briefing hosted on YouTube.</description>
      <media:thumbnail url="https://cdn.example/yt-thumb.jpg" />
      <media:content url="https://www.youtube.com/watch?v=abc123" medium="video" type="text/html" />
    </item>
  </channel>
</rss>
XML, 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'A concise original summary of the YouTube briefing.',
                            'location_label' => 'World',
                            'location_local' => null,
                            'location_regional' => null,
                            'location_national' => null,
                            'country_iso2' => null,
                            'confidence' => 'medium',
                            'publisher' => 'Watch News',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 1])->assertExitCode(0);

        $post = Post::query()->firstOrFail();
        $this->assertSame('image', $post->media_type);
        $this->assertSame('https://cdn.example/yt-thumb.jpg', $post->media_url);
        $this->assertSame('https://cdn.example/yt-thumb.jpg', $post->thumbnail_url);
        $this->assertSame('https://www.youtube.com/watch?v=abc123', $post->link_url);
        $this->assertSame('https://www.youtube.com/watch?v=abc123', $post->source_url);
        $this->assertNotSame('video', $post->media_items[0]['type'] ?? null);
    }

    public function test_it_maps_video_enclosures_into_existing_media_fields(): void
    {
        config()->set('gazetteer_news.feeds', [[
            'key' => 'video',
            'label' => 'Video Feed',
            'url' => 'https://example.com/video.xml',
            'publisher' => 'Video News',
            'location_hint' => 'World',
        ]]);
        config()->set('gazetteer_news.llm.url', 'https://llm.example.test/v1/chat/completions');
        config()->set('gazetteer_news.llm.key', 'test-key');
        config()->set('gazetteer_news.llm.model', 'gpt-test');

        Http::fake([
            'https://example.com/video.xml' => Http::response($this->videoRssFeedXml(), 200),
            'https://llm.example.test/*' => Http::response([
                'choices' => [[
                    'message' => [
                        'content' => json_encode([
                            'summary' => 'A concise original summary of the video story.',
                            'location_label' => 'World',
                            'location_local' => null,
                            'location_regional' => null,
                            'location_national' => null,
                            'country_iso2' => null,
                            'confidence' => 'medium',
                            'publisher' => 'Video News',
                        ]),
                    ],
                ]],
            ], 200),
        ]);

        $this->artisan('gazetteer:ingest-rss', ['--limit' => 1])->assertExitCode(0);

        $post = Post::query()->firstOrFail();
        $this->assertSame('video', $post->media_type);
        $this->assertSame('https://cdn.example/clip.mp4', $post->media_url);
        $this->assertSame('https://cdn.example/clip-thumb.jpg', $post->thumbnail_url);
        $this->assertSame('video', $post->media_items[0]['type'] ?? null);
        $this->assertSame('https://cdn.example/clip.mp4', $post->media_items[0]['url'] ?? null);
    }

    private function rssFeedXml(): string
    {
        return <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Example Feed</title>
    <item>
      <title>Dublin transport update</title>
      <link>https://publisher.example/story-1?utm_source=rss</link>
      <guid>story-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description>Traffic changes are planned across the city centre this week.</description>
      <content:encoded><![CDATA[<p>More detail about buses, Luas, and local impact for Dublin commuters.</p>]]></content:encoded>
      <media:thumbnail url="https://cdn.example/story-1-thumb.jpg" />
      <media:content url="https://cdn.example/story-1.jpg" type="image/jpeg" medium="image" />
    </item>
  </channel>
</rss>
XML;
    }

    private function videoRssFeedXml(): string
    {
        return <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Video Feed</title>
    <item>
      <title>Global briefing clip</title>
      <link>https://publisher.example/video-1</link>
      <guid>video-guid-1</guid>
      <pubDate>Sun, 29 Nov 2026 13:00:00 GMT</pubDate>
      <description>A short video briefing for the day.</description>
      <enclosure url="https://cdn.example/clip.mp4" type="video/mp4" length="12345" />
      <media:thumbnail url="https://cdn.example/clip-thumb.jpg" />
    </item>
  </channel>
</rss>
XML;
    }
}
