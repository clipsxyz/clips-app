<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\LinkPreviewService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class LinkPreviewTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Queue::fake();
        // Every service HTTP call is wrapped in try/catch, so unstubbed requests must fail
        // fast instead of reaching the real network (the TikTok oEmbed path always follows
        // up with an OpenGraph fetch).
        Http::preventStrayRequests();
    }

    public function test_extracts_first_http_url_from_text(): void
    {
        $service = new LinkPreviewService;
        $this->assertSame(
            'https://www.youtube.com/watch?v=abc123',
            $service->extractFirstUrl('Check this https://www.youtube.com/watch?v=abc123 right now')
        );
        $this->assertNull($service->extractFirstUrl('no link here'));
    }

    public function test_rejects_private_urls(): void
    {
        $service = new LinkPreviewService;
        $this->assertNull($service->fetch('http://127.0.0.1/secret'));
        $this->assertNull($service->fetch('http://localhost/admin'));
    }

    public function test_fetches_youtube_oembed_preview(): void
    {
        Http::fake([
            'https://www.youtube.com/oembed*' => Http::response([
                'title' => 'Demo clip',
                'author_name' => 'Clips',
                'provider_name' => 'YouTube',
                'thumbnail_url' => 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
            ], 200),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.youtube.com/watch?v=abc');

        $this->assertNotNull($preview);
        $this->assertSame('Demo clip', $preview['title']);
        $this->assertSame('YouTube', $preview['source']);
        $this->assertSame('https://i.ytimg.com/vi/abc/hqdefault.jpg', $preview['image_url']);
    }

    public function test_parses_open_graph_tags(): void
    {
        Http::fake([
            'https://example.com/article' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Example article">'
                .'<meta property="og:description" content="A demo page">'
                .'<meta property="og:image" content="https://example.com/cover.jpg">'
                .'<meta property="og:site_name" content="Example">'
                .'</head></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://example.com/article');

        $this->assertSame('Example article', $preview['title']);
        $this->assertSame('A demo page', $preview['description']);
        $this->assertSame('https://example.com/cover.jpg', $preview['image_url']);
        $this->assertSame('Example', $preview['source']);
    }

    public function test_open_graph_falls_back_to_title_and_meta_description(): void
    {
        Http::fake([
            'https://news.example.com/story' => Http::response(
                '<html><head>'
                .'<title>Evening bulletin</title>'
                .'<meta name="description" content="The day in one paragraph">'
                .'<meta property="og:site_name" content="Example News">'
                .'<meta content="https://news.example.com/hero.jpg" property="og:image">'
                .'<meta property="og:image" content="https://news.example.com/logo.png">'
                .'</head></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://news.example.com/story');

        $this->assertSame('Evening bulletin', $preview['title']);
        $this->assertSame('The day in one paragraph', $preview['description']);
        $this->assertSame('Example News', $preview['site_name']);
        $this->assertSame('Example News', $preview['source']);
        $this->assertSame('https://news.example.com/hero.jpg', $preview['image_url']);
    }

    public function test_authenticated_preview_endpoint_returns_og_payload(): void
    {
        Http::fake([
            'https://example.com/hello' => Http::response(
                '<html><head><meta property="og:title" content="Hello"><meta property="og:image" content="https://example.com/h.jpg"></head></html>',
                200
            ),
        ]);

        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum')
            ->getJson('/api/link-preview?url='.urlencode('https://example.com/hello'))
            ->assertOk()
            ->assertJsonPath('title', 'Hello')
            ->assertJsonPath('url', 'https://example.com/hello');
    }

    public function test_creating_a_post_persists_link_preview_from_body(): void
    {
        Http::fake([
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'A TikTok',
                'provider_name' => 'TikTok',
                'thumbnail_url' => 'https://example.com/tiktok.jpg',
            ], 200),
        ]);

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->postJson('/api/posts', [
                'text' => 'Watch this https://www.tiktok.com/@user/video/123',
                'location' => 'Dublin',
            ])
            ->assertStatus(201);

        $this->assertSame('A TikTok', $response->json('link_preview.title'));
        $this->assertSame('TikTok', $response->json('link_preview.source'));
        $this->assertDatabaseHas('posts', [
            'id' => $response->json('id'),
        ]);
        $this->assertSame(
            'A TikTok',
            \App\Models\Post::find($response->json('id'))?->link_preview['title'] ?? null
        );
    }

    public function test_creating_a_post_persists_explicit_link_url(): void
    {
        Http::fake([
            'https://example.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Example">'
                .'<meta property="og:image" content="https://cdn.example.com/cover.jpg">'
                .'</head></html>',
                200,
                ['Content-Type' => 'text/html']
            ),
        ]);

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->postJson('/api/posts', [
                'text' => 'Check this out',
                'location' => 'Dublin',
                'link_url' => 'example.com/path',
                'card_style' => 'solid-black',
            ])
            ->assertStatus(201);

        $this->assertSame('https://example.com/path', $response->json('link_url'));
        $this->assertSame('https://example.com/path', $response->json('linkUrl'));
        $this->assertDatabaseHas('posts', [
            'id' => $response->json('id'),
            'link_url' => 'https://example.com/path',
            'text_content' => 'Check this out',
        ]);

        $post = \App\Models\Post::find($response->json('id'));
        $this->assertNotNull($post);
        $api = \App\Http\Controllers\Api\PostController::toApiArray($post, $user);
        // Stay text-only: OG cover must not be promoted into media_url for link_url stickers.
        $this->assertSame('https://example.com/path', $api['link_url'] ?? null);
        $this->assertTrue(empty($api['media_url']));
        $this->assertNotSame('image', $api['media_type'] ?? null);
    }

    public function test_creating_a_post_rejects_invalid_link_url(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/posts', [
                'text' => 'Bad link',
                'location' => 'Dublin',
                'link_url' => 'not a url',
            ])
            ->assertStatus(422)
            ->assertJsonPath('error', 'Invalid link_url');
    }

    public function test_normalize_public_http_url_accepts_bare_hosts(): void
    {
        $service = new LinkPreviewService;
        $this->assertSame('https://news.example.com', $service->normalizePublicHttpUrl('news.example.com'));
        $this->assertSame('https://news.example.com/a', $service->normalizePublicHttpUrl('https://news.example.com/a'));
        $this->assertNull($service->normalizePublicHttpUrl(''));
        $this->assertNull($service->normalizePublicHttpUrl('not a url'));
        $this->assertNull($service->normalizePublicHttpUrl('ftp://example.com'));
        $this->assertNull($service->normalizePublicHttpUrl('http://localhost/secret'));
    }

    public function test_direct_mp4_url_is_marked_as_inline_video(): void
    {
        Http::fake();

        $preview = (new LinkPreviewService)->fetch('https://cdn.example.com/clips/demo.mp4?token=abc');

        $this->assertNotNull($preview);
        $this->assertTrue($preview['is_direct_video']);
        $this->assertSame('https://cdn.example.com/clips/demo.mp4?token=abc', $preview['video_url']);
        Http::assertNothingSent();
    }

    public function test_open_graph_video_url_is_playable_inline(): void
    {
        Http::fake([
            'https://example.com/watch' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Clip">'
                .'<meta property="og:image" content="https://example.com/still.jpg">'
                .'<meta property="og:video" content="https://cdn.example.com/watch.mp4">'
                .'</head></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://example.com/watch');

        $this->assertSame('https://cdn.example.com/watch.mp4', $preview['video_url']);
        $this->assertTrue($preview['is_direct_video']);
        $this->assertSame('https://example.com/still.jpg', $preview['image_url']);
    }

    public function test_tiktok_oembed_thumbnail_is_not_treated_as_mp4(): void
    {
        Http::fake([
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'A TikTok',
                'author_name' => 'creator',
                'provider_name' => 'TikTok',
                'thumbnail_url' => 'https://p16.tiktokcdn.com/cover.jpeg',
            ], 200),
            'https://www.tiktok.com/@user/video/123' => Http::response('<html></html>', 200),
            'https://p16.tiktokcdn.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.tiktok.com/@user/video/123');

        $this->assertSame('A TikTok', $preview['title']);
        $this->assertSame('@creator', $preview['description']);
        $this->assertNotNull($preview['image_url']);
        $this->assertNull($preview['video_url']);
        $this->assertFalse($preview['is_direct_video']);
    }

    public function test_tiktok_short_link_follows_redirect_before_oembed(): void
    {
        Http::fake([
            'https://vm.tiktok.com/*' => Http::response('', 302, [
                'Location' => 'https://www.tiktok.com/@gazetteer/video/7123456789?_t=ZP-abc&_r=1',
            ]),
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'Dublin night walk',
                'author_name' => 'gazetteer',
                'provider_name' => 'TikTok',
                'thumbnail_url' => 'https://p16.tiktokcdn.com/short-cover.jpeg',
            ], 200),
            'https://p16.tiktokcdn.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://vm.tiktok.com/ZMdeadbeef/');

        $this->assertSame('Dublin night walk', $preview['title']);
        $this->assertSame('@gazetteer', $preview['description']);
        $this->assertSame('TikTok', $preview['source']);
        $this->assertSame('https://www.tiktok.com/@gazetteer/video/7123456789', $preview['url']);
        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://www.tiktok.com/oembed')
            && str_contains(urldecode($request->url()), 'https://www.tiktok.com/@gazetteer/video/7123456789')
            && ! str_contains(urldecode($request->url()), '_t='));
    }

    public function test_tiktok_mobile_v_html_and_query_params_normalize_before_oembed(): void
    {
        Http::fake([
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'Mobile share clip',
                'author_name' => 'mobilecreator',
                'provider_name' => 'TikTok',
                'thumbnail_url' => 'https://p16.tiktokcdn.com/mobile-cover.jpeg',
            ], 200),
            'https://p16.tiktokcdn.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch(
            'https://m.tiktok.com/v/7987654321.html?_d=abc&share_app_id=123'
        );

        $this->assertSame('Mobile share clip', $preview['title']);
        $this->assertSame('@mobilecreator', $preview['description']);
        $this->assertSame('https://www.tiktok.com/video/7987654321', $preview['url']);
        Http::assertSent(fn ($request) => str_starts_with($request->url(), 'https://www.tiktok.com/oembed')
            && str_contains(urldecode($request->url()), 'https://www.tiktok.com/video/7987654321'));
    }

    public function test_tiktok_generic_landing_copy_is_not_kept_as_preview(): void
    {
        Http::fake([
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'Visit TikTok to discover videos!',
                'author_name' => 'TikTok',
                'provider_name' => 'TikTok',
                'thumbnail_url' => '',
            ], 200),
            'https://www.tiktok.com/@user/video/55*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Watch, follow, and discover more trending content.">'
                .'<meta property="og:description" content="Visit TikTok to discover videos!">'
                .'<title>TikTok - Make Your Day</title>'
                .'</head><body></body></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.tiktok.com/@user/video/55');

        $this->assertSame('TikTok', $preview['source']);
        $this->assertNull($preview['title']);
        $this->assertNull($preview['description']);
        $this->assertNull($preview['image_url']);
        $this->assertSame('https://www.tiktok.com/@user/video/55', $preview['url']);
    }

    public function test_tiktok_consent_redirect_still_extracts_video_id(): void
    {
        Http::fake([
            'https://vm.tiktok.com/*' => Http::response('', 302, [
                'Location' => 'https://www.tiktok.com/consent?redirect=https%3A%2F%2Fwww.tiktok.com%2F%40gazetteer%2Fvideo%2F7001112223',
            ]),
            'https://www.tiktok.com/consent*' => Http::response('', 302, [
                'Location' => 'https://www.tiktok.com/@gazetteer/video/7001112223?is_from_webapp=1',
            ]),
            'https://www.tiktok.com/oembed*' => Http::response([
                'title' => 'After consent',
                'author_name' => 'gazetteer',
                'provider_name' => 'TikTok',
                'thumbnail_url' => 'https://p16.tiktokcdn.com/consent-cover.jpeg',
            ], 200),
            'https://p16.tiktokcdn.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://vm.tiktok.com/ZMconsent1/');

        $this->assertSame('After consent', $preview['title']);
        $this->assertSame('https://www.tiktok.com/@gazetteer/video/7001112223', $preview['url']);
    }

    public function test_tiktok_rejects_homepage_title_and_uses_embedded_json(): void
    {
        Http::fake([
            'https://www.tiktok.com/oembed*' => Http::response(['error' => 'bad url'], 400),
            'https://www.tiktok.com/@user/video/99*' => Http::response(
                '<html><head><title>TikTok - Make Your Day</title>'
                .'<meta property="og:title" content="TikTok - Make Your Day">'
                .'</head><body>'
                .'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
                .'{"__DEFAULT_SCOPE__":{"webapp.video-detail":{"itemInfo":{"itemStruct":{'
                .'"desc":"Real caption from page",'
                .'"author":{"uniqueId":"realcreator"},'
                .'"video":{"cover":"https://p16.tiktokcdn.com/embedded-cover.jpeg"}'
                .'}}}}}'
                .'</script></body></html>',
                200
            ),
            'https://p16.tiktokcdn.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.tiktok.com/@user/video/99');

        $this->assertSame('Real caption from page', $preview['title']);
        $this->assertSame('@realcreator', $preview['description']);
        $this->assertNotNull($preview['image_url']);
    }

    public function test_instagram_title_and_engagement_description_are_polished(): void
    {
        Http::fake([
            'https://www.instagram.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Virgin Media News on Instagram: “Storm hits Dublin coast”">'
                .'<meta property="og:description" content="308 likes, 60 comments - virginmedianewsireland on December 3, 2026">'
                .'<meta property="og:image" content="https://scontent.cdninstagram.com/v/ig-cover.jpg">'
                .'<meta property="og:site_name" content="Instagram">'
                .'</head></html>',
                200,
                ['Content-Type' => 'text/html']
            ),
            'https://scontent.cdninstagram.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.instagram.com/p/igPolish1/');

        $this->assertSame('Storm hits Dublin coast', $preview['title']);
        $this->assertSame('@virginmedianewsireland', $preview['description']);
        $this->assertSame('Instagram', $preview['source']);
        $this->assertNotNull($preview['image_url']);
    }

    public function test_instagram_scrapes_og_and_json_ld_with_bot_user_agent(): void
    {
        Http::fake([
            'https://www.instagram.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Sunset over Dublin">'
                .'<meta property="og:description" content="@gazetteer">'
                .'<meta property="og:image" content="https://scontent.cdninstagram.com/v/cover.jpg">'
                .'<meta property="og:site_name" content="Instagram">'
                .'<script type="application/ld+json">'
                .'{"@type":"SocialMediaPosting","author":{"name":"gazetteer"},"caption":"Sunset over Dublin","image":"https://scontent.cdninstagram.com/v/cover.jpg"}'
                .'</script>'
                .'</head></html>',
                200,
                ['Content-Type' => 'text/html']
            ),
            'https://scontent.cdninstagram.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.instagram.com/p/abc123/');

        $this->assertSame('Instagram', $preview['source']);
        $this->assertSame('Sunset over Dublin', $preview['title']);
        $this->assertSame('@gazetteer', $preview['description']);
        $this->assertNotNull($preview['image_url']);
        $this->assertStringContainsString('/storage/link-previews/', (string) $preview['image_url']);
        $this->assertFalse($preview['is_direct_video']);
        Http::assertSent(fn ($request) => str_contains($request->url(), 'instagram.com/p/abc123')
            && str_contains((string) $request->header('User-Agent')[0], 'facebookexternalhit'));
    }

    public function test_instagram_private_or_login_wall_keeps_generic_fallback(): void
    {
        Http::fake([
            'https://www.instagram.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Instagram">'
                .'<meta property="og:description" content="Create an account or log in to Instagram">'
                .'<title>Instagram</title>'
                .'</head></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.instagram.com/p/private1/');

        $this->assertSame('Instagram', $preview['source']);
        $this->assertSame('Check out my Instagram post', $preview['title']);
        $this->assertSame('View on Instagram', $preview['description']);
        $this->assertNull($preview['image_url']);
    }

    public function test_instagram_oembed_uses_facebook_graph_when_configured(): void
    {
        config([
            'services.facebook.app_id' => '111',
            'services.facebook.app_secret' => 'secret',
            'services.facebook.graph_version' => 'v20.0',
        ]);

        Http::fake([
            'https://graph.facebook.com/*' => Http::response([
                'title' => 'A reel',
                'author_name' => 'gazetteer',
                'thumbnail_url' => 'https://scontent.cdninstagram.com/thumb.jpg',
                'provider_name' => 'Instagram',
            ], 200),
            'https://scontent.cdninstagram.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
            'https://www.instagram.com/*' => Http::response('should not scrape', 200),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://www.instagram.com/reel/xyz/');

        $this->assertSame('A reel', $preview['title']);
        $this->assertSame('Instagram', $preview['source']);
        $this->assertNotNull($preview['image_url']);
        $this->assertStringContainsString('/storage/link-previews/', (string) $preview['image_url']);
        Http::assertNotSent(fn ($request) => str_contains($request->url(), 'instagram.com/reel'));
    }

    public function test_twitter_oembed_merges_author_and_og_image(): void
    {
        Http::fake([
            'https://publish.twitter.com/oembed*' => Http::response([
                'author_name' => 'Gazetteer',
                'provider_name' => 'Twitter',
                'html' => '<blockquote>Hello from X</blockquote>',
            ], 200),
            'https://x.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Hello from X">'
                .'<meta property="og:image" content="https://pbs.twimg.com/media/demo.jpg">'
                .'<meta property="og:site_name" content="X">'
                .'</head></html>',
                200
            ),
        ]);

        $preview = (new LinkPreviewService)->fetch('https://x.com/gazetteer/status/123');

        $this->assertSame('X', $preview['source']);
        $this->assertSame('Hello from X', $preview['title']);
        $this->assertSame('Gazetteer', $preview['description']);
        $this->assertSame('https://pbs.twimg.com/media/demo.jpg', $preview['image_url']);
    }

    public function test_parse_link_endpoint_returns_oembed_thumbnail_and_title(): void
    {
        config([
            'services.facebook.app_id' => '111',
            'services.facebook.app_secret' => 'secret',
            'services.facebook.graph_version' => 'v20.0',
        ]);

        Http::fake([
            'https://graph.facebook.com/*' => Http::response([
                'title' => 'Sunset reel',
                'thumbnail_url' => 'https://scontent.cdninstagram.com/cover.jpg',
                'provider_name' => 'Instagram',
            ], 200),
            'https://scontent.cdninstagram.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->getJson('/api/v1/parse-link?url='.urlencode('https://www.instagram.com/reel/parse1/'))
            ->assertOk()
            ->assertJsonPath('title', 'Sunset reel')
            ->assertJsonPath('source', 'Instagram');

        $this->assertStringContainsString('/storage/link-previews/', (string) $response->json('thumbnail_url'));
        $this->assertStringContainsString('/storage/link-previews/', (string) $response->json('image_url'));
    }

    public function test_creating_a_story_persists_link_preview_from_body(): void
    {
        Http::fake([
            'https://www.youtube.com/oembed*' => Http::response([
                'title' => 'Story clip',
                'provider_name' => 'YouTube',
                'thumbnail_url' => 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
            ], 200),
        ]);

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->postJson('/api/stories', [
                'text' => 'https://www.youtube.com/watch?v=abc123',
            ])
            ->assertStatus(201);

        $this->assertSame('Story clip', $response->json('link_preview.title'));
        $this->assertSame('YouTube', $response->json('link_preview.source'));
        $this->assertSame(
            'Story clip',
            \App\Models\Story::find($response->json('id'))?->link_preview['title'] ?? null
        );
    }

    public function test_client_lan_proxied_thumb_is_kept_on_story_store(): void
    {
        Http::preventStrayRequests();

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->postJson('/api/stories', [
                'text' => 'https://www.instagram.com/reel/keepThumb1/',
                'link_preview' => [
                    'url' => 'https://www.instagram.com/reel/keepThumb1/',
                    'title' => 'Sunset reel',
                    'description' => 'Golden hour',
                    // Composer just scraped this via parse-link on a LAN handset.
                    'image_url' => 'http://192.168.1.9:8000/storage/link-previews/abc123.jpg',
                    'source' => 'Instagram',
                    'site_name' => 'Instagram',
                ],
            ])
            ->assertStatus(201);

        // Response rewrites onto the request host for the phone; DB keeps the relative path.
        $this->assertStringContainsString(
            '/storage/link-previews/abc123.jpg',
            (string) $response->json('link_preview.image_url')
        );
        $this->assertSame(
            '/storage/link-previews/abc123.jpg',
            \App\Models\Story::find($response->json('id'))?->link_preview['image_url'] ?? null
        );
    }

    public function test_sparse_instagram_client_preview_is_rescraped_on_store(): void
    {
        Http::fake([
            'https://www.instagram.com/*' => Http::response(
                '<html><head>'
                .'<meta property="og:title" content="Real caption">'
                .'<meta property="og:image" content="https://scontent.cdninstagram.com/v/cover.jpg">'
                .'</head></html>',
                200
            ),
            'https://scontent.cdninstagram.com/*' => Http::response('fake-image-bytes', 200, ['Content-Type' => 'image/jpeg']),
        ]);

        $user = User::factory()->create();
        $response = $this->actingAs($user, 'sanctum')
            ->postJson('/api/stories', [
                'text' => 'https://www.instagram.com/reel/sparse1/',
                'link_preview' => [
                    'url' => 'https://www.instagram.com/reel/sparse1/',
                    'title' => 'Check out my Instagram reel',
                    'description' => 'View on Instagram',
                    'source' => 'Instagram',
                ],
            ])
            ->assertStatus(201);

        $this->assertSame('Real caption', $response->json('link_preview.title'));
        $this->assertStringContainsString(
            '/storage/link-previews/',
            (string) $response->json('link_preview.image_url')
        );
    }
}
