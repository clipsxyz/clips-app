<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class LinkPreviewService
{
    private const CACHE_TTL_SECONDS = 21600;
    private const MAX_HTML_BYTES = 512000;
    private const MAX_THUMB_BYTES = 2_500_000;
    private const UA = 'Mozilla/5.0 (compatible; ClipsBot/1.0; +https://clips.app) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    /** TikTok oEmbed / redirects prefer a normal browser UA over bot strings. */
    private const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    private const BOT_UA_FACEBOOK = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
    private const BOT_UA_TWITTER = 'Twitterbot/1.0';

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}|null
     */
    public function previewFromText(?string $text): ?array
    {
        $url = $this->extractFirstUrl((string) $text);
        if ($url === null) {
            return null;
        }

        return $this->fetch($url);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}|null
     */
    public function normalizeClientPayload(array $payload): ?array
    {
        $url = $this->normalizeUrl((string) ($payload['url'] ?? ''));
        if ($url === null || ! $this->isPublicHttpUrl($url)) {
            return null;
        }

        $title = $this->cleanText($payload['title'] ?? null, 200);
        $description = $this->cleanText($payload['description'] ?? null, 300);
        $image = $this->normalizeClientImageUrl((string) ($payload['image_url'] ?? $payload['imageUrl'] ?? ''));
        $siteName = $this->cleanText($payload['site_name'] ?? $payload['siteName'] ?? null, 80);
        $video = $this->playableMediaUrl((string) ($payload['video_url'] ?? $payload['videoUrl'] ?? ''), $url);
        $isDirectVideo = $this->isDirectVideoUrl($url)
            || ($video !== null)
            || filter_var($payload['is_direct_video'] ?? $payload['isDirectVideo'] ?? false, FILTER_VALIDATE_BOOLEAN);

        return $this->finalizePreview([
            'url' => $url,
            'title' => $title,
            'description' => $description,
            'image_url' => $image,
            'site_name' => $siteName,
            'source' => $this->sourceLabel($url, $siteName),
            'video_url' => $video ?? ($this->isDirectVideoUrl($url) ? $url : null),
            'is_direct_video' => $isDirectVideo,
        ]);
    }

    /**
     * Accept a composer preview, keep proxied app thumbs, and re-scrape when the
     * client only had a hostname / "Check out my Instagram" fallback.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>|null
     */
    public function acceptClientPayload(array $payload): ?array
    {
        $normalized = $this->normalizeClientPayload($payload);
        if ($normalized === null) {
            return null;
        }

        $host = strtolower((string) parse_url((string) $normalized['url'], PHP_URL_HOST));
        $social = $this->isInstagramHost($host) || $this->isTikTokHost($host);
        if ($social && $this->isSparseClientSocialPreview($normalized)) {
            $fetched = $this->fetch((string) $normalized['url']);
            if (is_array($fetched)) {
                $normalized = $this->mergePreviewFields($normalized, $fetched) ?? $normalized;
                $normalized = $this->finalizePreview($normalized);
            }
        } else {
            $normalized = $this->proxyThumbnailIfNeeded($normalized);
        }

        return $this->toClientPayload($normalized);
    }

    /** True when a stored story preview still needs a real thumbnail scrape. */
    public function previewNeedsEnrichment(?array $preview): bool
    {
        if (! is_array($preview) || empty($preview['url'])) {
            return true;
        }

        return $this->isSparseClientSocialPreview($preview);
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}|null
     */
    public function fetch(string $url): ?array
    {
        $url = $this->normalizeUrl($url);
        if ($url === null || ! $this->isPublicHttpUrl($url)) {
            return null;
        }

        if ($this->isDirectVideoUrl($url)) {
            return $this->directVideoPreview($url);
        }

        $cacheKey = 'link_preview:v8:'.sha1($url);
        $cached = Cache::get($cacheKey);
        if (is_array($cached) && ! empty($cached['url'])) {
            // Never revive a previously cached TikTok landing-page marketing string.
            if ($this->isTikTokHost((string) parse_url((string) $cached['url'], PHP_URL_HOST))
                && $this->isGenericTikTokLanding($cached)) {
                Cache::forget($cacheKey);
            } else {
                return $this->withInstagramFallback($url, $this->finalizePreview($cached));
            }
        }

        $host = strtolower((string) parse_url($url, PHP_URL_HOST));

        if ($this->isInstagramHost($host)) {
            $preview = $this->resolveInstagramPreview($url);
            $preview = $this->finalizePreview($preview);
            $preview = $this->proxyThumbnailIfNeeded($preview);
            Cache::put($cacheKey, $preview, self::CACHE_TTL_SECONDS);

            return $preview;
        }

        if ($this->isTikTokHost($host)) {
            $preview = $this->resolveTikTokPreview($url);
            $preview = $this->finalizePreview($preview);
            // Generic landing copy must never be stored as a "valid" video preview.
            if ($this->isGenericTikTokLanding($preview)) {
                $preview = $this->emptyTikTokPreview((string) ($preview['url'] ?? $url));
            } else {
                $preview = $this->proxyThumbnailIfNeeded($preview);
            }
            Cache::put($cacheKey, $preview, self::CACHE_TTL_SECONDS);

            return $preview;
        }

        $preview = $this->fetchOEmbed($url);
        $og = $this->fetchOpenGraph($url, $this->preferBotUserAgents($host));
        if ($preview === null) {
            $preview = $og;
        } elseif (is_array($og)) {
            $preview = $this->mergePreviewFields($preview, $og);
        }

        $preview = $this->withInstagramFallback($url, $preview);
        if ($preview === null) {
            $preview = [
                'url' => $url,
                'title' => null,
                'description' => null,
                'image_url' => null,
                'site_name' => null,
                'source' => $this->sourceLabel($url, null),
                'video_url' => null,
                'is_direct_video' => false,
            ];
        }

        $preview = $this->finalizePreview($preview);
        $preview = $this->proxyThumbnailIfNeeded($preview);

        Cache::put($cacheKey, $preview, self::CACHE_TTL_SECONDS);

        return $preview;
    }

    /**
     * @param  array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}  $preview
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, thumbnail_url: ?string, site_name: ?string, source: string, is_direct_video: bool}
     */
    public function toClientPayload(array $preview): array
    {
        $preview['thumbnail_url'] = $preview['image_url'] ?? null;
        $preview['video_url'] = $preview['video_url'] ?? null;

        return $preview;
    }

    /**
     * @param  array<string, mixed>  $preview
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}
     */
    private function finalizePreview(array $preview): array
    {
        $pageUrl = (string) ($preview['url'] ?? '');
        $video = $preview['video_url'] ?? null;
        if (! is_string($video) || $video === '' || ! $this->isDirectVideoUrl($video) || ! $this->isPublicHttpUrl($video)) {
            $video = $this->isDirectVideoUrl($pageUrl) ? $pageUrl : null;
        }
        $preview['video_url'] = $video;
        $preview['is_direct_video'] = $video !== null;

        $host = strtolower((string) parse_url($pageUrl, PHP_URL_HOST));
        if ($this->isInstagramHost($host) || strcasecmp((string) ($preview['source'] ?? ''), 'Instagram') === 0) {
            $preview = $this->polishInstagramPreview($preview);
        }
        if ($this->isTikTokHost($host) || strcasecmp((string) ($preview['source'] ?? ''), 'TikTok') === 0) {
            $preview = $this->polishTikTokPreview($preview);
        }

        return $preview;
    }

    public function extractFirstUrl(string $text): ?string
    {
        if (! preg_match('#https?://[^\s<>"\']+#i', $text, $match)) {
            return null;
        }

        return $this->normalizeUrl(rtrim($match[0], '.,);]!?'));
    }

    /**
     * Normalize a composer-supplied link to a public http(s) URL.
     * Empty input → null. Bare domains get an https:// prefix.
     */
    public function normalizePublicHttpUrl(?string $raw): ?string
    {
        $raw = trim((string) $raw);
        if ($raw === '') {
            return null;
        }
        $raw = preg_replace('/[\x{200B}-\x{200D}\x{FEFF}]/u', '', $raw) ?? $raw;
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }
        if (! preg_match('#^https?://#i', $raw)) {
            $raw = 'https://'.ltrim($raw, '/');
        }
        $url = $this->normalizeUrl($raw);
        if ($url === null || ! $this->isPublicHttpUrl($url)) {
            return null;
        }
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        // Reject whitespace / nonsense hosts that parse_url still accepts.
        if ($host === '' || ! preg_match('/^[a-z0-9.-]+$/i', $host) || ! str_contains($host, '.')) {
            return null;
        }

        return $url;
    }

    /**
     * Instagram: Graph oEmbed when configured, then free bot OG / JSON-LD scrape.
     * Generic share prompt is only used when the post is private/deleted (no image).
     *
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}
     */
    private function resolveInstagramPreview(string $url): array
    {
        $preview = $this->fetchInstagramOEmbed($url);
        if ($this->isSparseSocialPreview($preview)) {
            $og = $this->fetchOpenGraph($url, true);
            $preview = $this->mergePreviewFields($preview, $og);
        }

        $resolved = $this->withInstagramFallback($url, $preview) ?? [
            'url' => $url,
            'title' => $this->instagramSharePrompt($url),
            'description' => 'View on Instagram',
            'image_url' => null,
            'site_name' => 'Instagram',
            'source' => 'Instagram',
            'video_url' => null,
            'is_direct_video' => false,
        ];

        return $this->polishInstagramPreview($resolved);
    }

    /**
     * TikTok: expand short/mobile share links, then oEmbed; fall back to OG / embedded JSON.
     *
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}
     */
    private function resolveTikTokPreview(string $url): array
    {
        $canonical = $this->resolveTikTokCanonicalUrl($url) ?? $this->stripAllQueryParams($url) ?? $url;
        $preview = $this->fetchTikTokOEmbed($canonical);
        if ($this->isSparseTikTokPreview($preview)) {
            $og = $this->fetchOpenGraph($canonical, true);
            // Drop marketing OG so it cannot poison the merge.
            if (is_array($og) && $this->isGenericTikTokLanding($og)) {
                $og = null;
            }
            $preview = $this->mergePreviewFields($preview, $og);
        }
        if ($this->isSparseTikTokPreview($preview)) {
            $embedded = $this->fetchTikTokEmbeddedPreview($canonical);
            $preview = $this->mergePreviewFields($preview, $embedded);
        }

        if ($preview === null || $this->isGenericTikTokLanding($preview)) {
            return $this->emptyTikTokPreview($canonical);
        }

        $preview['url'] = $canonical;
        $preview['site_name'] = 'TikTok';
        $preview['source'] = 'TikTok';

        return $this->polishTikTokPreview($preview);
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}
     */
    private function emptyTikTokPreview(string $url): array
    {
        return [
            'url' => $url,
            'title' => null,
            'description' => null,
            'image_url' => null,
            'site_name' => 'TikTok',
            'source' => 'TikTok',
            'video_url' => null,
            'is_direct_video' => false,
        ];
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}|null
     */
    private function fetchTikTokOEmbed(string $url): ?array
    {
        $endpoint = 'https://www.tiktok.com/oembed?url='.rawurlencode($url);
        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'User-Agent' => self::BROWSER_UA,
                    'Accept' => 'application/json',
                ])
                ->get($endpoint);
            if (! $response->successful()) {
                return null;
            }
            $json = $response->json();
            if (! is_array($json)) {
                return null;
            }
            $title = $this->cleanText($json['title'] ?? null, 200);
            $author = $this->cleanText($json['author_name'] ?? null, 300);
            $image = $this->normalizeUrl((string) ($json['thumbnail_url'] ?? ''));
            if ($this->isGenericTikTokTitle($title) && ($image === null || ! $this->isPublicHttpUrl($image))) {
                return null;
            }
            if ($this->isGenericTikTokTitle($title)) {
                $title = null;
            }

            return [
                'url' => $url,
                'title' => $title,
                'description' => $author,
                'image_url' => $image && $this->isPublicHttpUrl($image) ? $image : null,
                'site_name' => 'TikTok',
                'source' => 'TikTok',
                'video_url' => null,
                'is_direct_video' => false,
            ];
        } catch (\Throwable $e) {
            Log::info('link_preview.tiktok_oembed_failed', ['url' => $url, 'error' => $e->getMessage()]);

            return null;
        }
    }

    private function fetchOEmbed(string $url): ?array
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $endpoint = null;
        if (str_contains($host, 'youtube.com') || $host === 'youtu.be' || str_ends_with($host, '.youtube.com')) {
            $endpoint = 'https://www.youtube.com/oembed?format=json&url='.rawurlencode($url);
        } elseif ($this->isTikTokHost($host)) {
            $endpoint = 'https://www.tiktok.com/oembed?url='.rawurlencode($url);
        } elseif (str_contains($host, 'vimeo.com')) {
            $endpoint = 'https://vimeo.com/api/oembed.json?url='.rawurlencode($url);
        } elseif ($this->isTwitterHost($host)) {
            $endpoint = 'https://publish.twitter.com/oembed?url='.rawurlencode($url);
        } elseif ($this->isInstagramHost($host)) {
            return $this->fetchInstagramOEmbed($url);
        }

        if ($endpoint === null) {
            return null;
        }

        try {
            $response = Http::timeout(8)
                ->withHeaders(['User-Agent' => self::UA, 'Accept' => 'application/json'])
                ->get($endpoint);
            if (! $response->successful()) {
                return null;
            }
            $json = $response->json();
            if (! is_array($json)) {
                return null;
            }
            $title = $this->cleanText($json['title'] ?? null, 200);
            // X/Twitter oEmbed has no title — author + tweet html text are the useful bits.
            if ($title === null && $this->isTwitterHost($host)) {
                $title = $this->cleanText($this->plainTextFromOEmbedHtml((string) ($json['html'] ?? '')), 200)
                    ?? $this->cleanText($json['author_name'] ?? null, 200);
            }
            $siteName = $this->cleanText($json['provider_name'] ?? null, 80);
            if ($this->isTwitterHost($host)) {
                $siteName = $siteName ?: 'X';
            }
            $image = $this->normalizeUrl((string) ($json['thumbnail_url'] ?? ''));
            $video = $this->playableMediaUrl((string) ($json['video_url'] ?? ''), $url);
            $author = $this->cleanText($json['author_name'] ?? null, 300);

            return [
                'url' => $url,
                'title' => $title,
                'description' => $author,
                'image_url' => $image && $this->isPublicHttpUrl($image) ? $image : null,
                'site_name' => $siteName,
                'source' => $this->sourceLabel($url, $siteName),
                'video_url' => $video,
                'is_direct_video' => $video !== null,
            ];
        } catch (\Throwable $e) {
            Log::info('link_preview.oembed_failed', ['url' => $url, 'error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * Instagram oEmbed via Graph API (app token) when Facebook credentials are configured.
     *
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}|null
     */
    private function fetchInstagramOEmbed(string $url): ?array
    {
        $appId = (string) config('services.facebook.app_id');
        $secret = (string) config('services.facebook.app_secret');
        $version = (string) (config('services.facebook.graph_version') ?: 'v20.0');
        if ($appId === '' || $secret === '') {
            return null;
        }

        $endpoint = 'https://graph.facebook.com/'.$version.'/instagram_oembed?url='.rawurlencode($url)
            .'&access_token='.rawurlencode($appId.'|'.$secret);

        try {
            $response = Http::timeout(8)
                ->withHeaders(['Accept' => 'application/json'])
                ->get($endpoint);
            if (! $response->successful()) {
                return null;
            }
            $json = $response->json();
            if (! is_array($json)) {
                return null;
            }
            $title = $this->cleanText($json['title'] ?? $json['author_name'] ?? null, 200);
            $image = $this->normalizeUrl((string) ($json['thumbnail_url'] ?? ''));
            if ($title === null && ($image === null || ! $this->isPublicHttpUrl($image))) {
                return null;
            }

            return [
                'url' => $url,
                'title' => $title,
                'description' => $this->cleanText($json['author_name'] ?? null, 300),
                'image_url' => $image && $this->isPublicHttpUrl($image) ? $image : null,
                'site_name' => 'Instagram',
                'source' => 'Instagram',
                'video_url' => null,
                'is_direct_video' => false,
            ];
        } catch (\Throwable $e) {
            Log::info('link_preview.instagram_oembed_failed', ['url' => $url, 'error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * @param  array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video?: bool}|null  $preview
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}|null
     */
    private function withInstagramFallback(string $url, ?array $preview): ?array
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        if (! $this->isInstagramHost($host)) {
            return $preview;
        }

        if (! $this->isSparseSocialPreview($preview) && is_array($preview)) {
            $preview['site_name'] = $preview['site_name'] ?: 'Instagram';
            $preview['source'] = 'Instagram';
            $preview['is_direct_video'] = (bool) ($preview['is_direct_video'] ?? false);
            // Drop login-wall titles when we already have a real thumbnail.
            if ($this->isGenericInstagramTitle((string) ($preview['title'] ?? '')) && ! empty($preview['image_url'])) {
                $caption = $this->cleanText($preview['description'] ?? null, 200);
                if ($caption !== null && ! $this->isGenericInstagramTitle($caption)) {
                    $preview['title'] = $caption;
                }
            }

            return $preview;
        }

        return [
            'url' => $url,
            'title' => $this->cleanText(is_array($preview) ? ($preview['title'] ?? null) : null, 200)
                ?? $this->instagramSharePrompt($url),
            'description' => $this->cleanText(is_array($preview) ? ($preview['description'] ?? null) : null, 300)
                ?? 'View on Instagram',
            'image_url' => is_array($preview) && ! empty($preview['image_url']) ? $preview['image_url'] : null,
            'site_name' => 'Instagram',
            'source' => 'Instagram',
            'video_url' => null,
            'is_direct_video' => false,
        ];
    }

    /**
     * True when we still need a richer scrape (no real thumbnail / only login-wall copy).
     *
     * @param  array<string, mixed>|null  $preview
     */
    private function isSparseSocialPreview(?array $preview): bool
    {
        if ($preview === null) {
            return true;
        }
        if ($this->hasUsablePreviewImage($preview)) {
            return false;
        }
        $title = trim((string) ($preview['title'] ?? ''));
        $description = trim((string) ($preview['description'] ?? ''));
        if ($title === '' && $description === '') {
            return true;
        }

        return $this->isGenericInstagramTitle($title)
            && ($description === '' || $this->isGenericInstagramTitle($description) || strcasecmp($description, 'View on Instagram') === 0);
    }

    /** Instagram / TikTok client payloads with no real thumb still need a server scrape. */
    private function isSparseClientSocialPreview(?array $preview): bool
    {
        if ($preview === null || empty($preview['url'])) {
            return true;
        }
        if ($this->hasUsablePreviewImage($preview)) {
            return false;
        }
        $host = strtolower((string) parse_url((string) $preview['url'], PHP_URL_HOST));
        if ($this->isInstagramHost($host)) {
            return $this->isSparseSocialPreview($preview);
        }
        if ($this->isTikTokHost($host)) {
            return $this->isSparseTikTokPreview($preview);
        }

        return false;
    }

    private function hasUsablePreviewImage(?array $preview): bool
    {
        $image = is_array($preview) ? trim((string) ($preview['image_url'] ?? '')) : '';
        if ($image === '') {
            return false;
        }
        if ($this->isAppProxiedThumb($image)) {
            return true;
        }

        return $this->isPublicHttpUrl($image);
    }

    private function isAppProxiedThumb(string $url): bool
    {
        if (preg_match('#^/storage/link-previews/#i', $url)) {
            return true;
        }

        return (bool) preg_match('~/storage/link-previews/[^?\s#]+~i', $url);
    }

    private function isGenericInstagramTitle(string $title): bool
    {
        $normalized = strtolower(trim($title));
        if ($normalized === '' || $normalized === 'instagram') {
            return true;
        }

        return (bool) preg_match('/^check out my instagram( (post|reel|story))?$/i', $title);
    }

    private function isGenericTikTokTitle(?string $title): bool
    {
        $normalized = strtolower(trim((string) $title));
        if ($normalized === '' || $normalized === 'tiktok') {
            return true;
        }

        return str_contains($normalized, 'make your day')
            || str_contains($normalized, 'visit tiktok to discover')
            || str_contains($normalized, 'watch, follow, and discover')
            || str_contains($normalized, 'discover more trending')
            || $normalized === 'tiktok - make your day';
    }

    /**
     * True when the payload is TikTok's generic landing / consent marketing, not a video.
     *
     * @param  array<string, mixed>  $preview
     */
    private function isGenericTikTokLanding(array $preview): bool
    {
        $title = is_string($preview['title'] ?? null) ? $preview['title'] : null;
        $description = is_string($preview['description'] ?? null) ? $preview['description'] : null;
        $hasImage = ! empty($preview['image_url']) && $this->isPublicHttpUrl((string) $preview['image_url']);
        if ($this->isGenericTikTokTitle($title) || $this->isGenericTikTokTitle($description)) {
            // A real CDN cover with a real author still counts even if title was scrubbed null.
            if ($hasImage && is_string($description) && preg_match('/^@?[A-Za-z0-9._]{2,}$/', trim($description)) === 1
                && ! $this->isGenericTikTokTitle($description)) {
                return false;
            }
            if ($hasImage && $title !== null && ! $this->isGenericTikTokTitle($title)) {
                return false;
            }
            // Generic title/desc and no usable video cover → landing page.
            if (! $hasImage) {
                return true;
            }
            // Generic marketing title even when some brand image leaked in.
            if ($this->isGenericTikTokTitle($title)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>|null  $preview
     */
    private function isSparseTikTokPreview(?array $preview): bool
    {
        if ($preview === null) {
            return true;
        }
        if ($this->isGenericTikTokLanding($preview)) {
            return true;
        }
        if ($this->hasUsablePreviewImage($preview)) {
            $title = (string) ($preview['title'] ?? '');
            if ($title !== '' && ! $this->isGenericTikTokTitle($title)) {
                return false;
            }
            // Thumbnail alone is enough — author can fill the subtitle.
            return false;
        }

        return $this->isGenericTikTokTitle($preview['title'] ?? null);
    }

    /**
     * Strip "<Author> on Instagram: “caption”" and likes/comments dumps.
     *
     * @param  array<string, mixed>  $preview
     * @return array<string, mixed>
     */
    private function polishInstagramPreview(array $preview): array
    {
        $title = is_string($preview['title'] ?? null) ? $preview['title'] : null;
        $description = is_string($preview['description'] ?? null) ? $preview['description'] : null;

        $cleanedTitle = $this->cleanInstagramTitle($title);
        $handle = $this->extractInstagramHandle($description, $title, $cleanedTitle);
        if ($cleanedTitle !== null) {
            $preview['title'] = $cleanedTitle;
        }
        if ($handle !== null) {
            $preview['description'] = $handle;
        } elseif ($description !== null && $this->isInstagramEngagementDump($description)) {
            $preview['description'] = null;
        }

        return $preview;
    }

    private function cleanInstagramTitle(?string $title): ?string
    {
        if ($title === null) {
            return null;
        }
        $text = trim($title);
        // "Virgin Media News on Instagram: “Caption here”"
        if (preg_match('/^(.+?)\s+on\s+Instagram:\s*[“"«]?(.+?)[”"»]?\s*$/iu', $text, $m)) {
            $text = trim($m[2]);
        }
        $text = trim($text, " \t\n\r\0\x0B\"'“”„«»");
        // Collapse doubled curly quotes left from partial scrapes.
        $text = preg_replace('/^[“"«]+|[”"»]+$/u', '', $text) ?? $text;
        $text = trim($text);

        return $this->cleanText($text !== '' ? $text : null, 200);
    }

    private function isInstagramEngagementDump(string $text): bool
    {
        return (bool) preg_match('/^\d[\d,]*\s+likes?,\s*\d[\d,]*\s+comments?\b/i', trim($text));
    }

    private function extractInstagramHandle(?string $description, ?string $rawTitle, ?string $cleanedTitle): ?string
    {
        $candidates = array_filter([$description, $rawTitle, $cleanedTitle], fn ($v) => is_string($v) && $v !== '');
        foreach ($candidates as $text) {
            if (preg_match('/^\d[\d,]*\s+likes?,\s*\d[\d,]*\s+comments?\s*[-–—]\s*@?([A-Za-z0-9._]+)\b/iu', $text, $m)) {
                return '@'.$m[1];
            }
            if (preg_match('/\b@([A-Za-z0-9._]{2,})\b/', $text, $m)) {
                return '@'.$m[1];
            }
        }
        if (is_string($rawTitle) && preg_match('/^(.+?)\s+on\s+Instagram:/iu', $rawTitle, $m)) {
            $slug = preg_replace('/[^A-Za-z0-9._]+/', '', strtolower(str_replace(' ', '', $m[1])));
            // Prefer a real handle from the engagement dump over a display-name slug.
            if (is_string($description) && preg_match('/[-–—]\s*@?([A-Za-z0-9._]+)\s+on\b/iu', $description, $hm)) {
                return '@'.$hm[1];
            }
            if (is_string($description) && preg_match('/^\d[\d,]*\s+likes?,\s*\d[\d,]*\s+comments?\s*[-–—]\s*([A-Za-z0-9._]+)\b/iu', $description, $hm)) {
                return '@'.$hm[1];
            }
            if (is_string($slug) && $slug !== '' && strlen($slug) >= 2) {
                // Display names are not handles — only return when description already had @.
                return null;
            }
        }

        return null;
    }

    /**
     * Drop homepage marketing titles when a real caption/author exists.
     *
     * @param  array<string, mixed>  $preview
     * @return array<string, mixed>
     */
    private function polishTikTokPreview(array $preview): array
    {
        $title = is_string($preview['title'] ?? null) ? $preview['title'] : null;
        if ($this->isGenericTikTokTitle($title)) {
            $preview['title'] = null;
        }
        $author = is_string($preview['description'] ?? null) ? trim($preview['description']) : '';
        if ($this->isGenericTikTokTitle($author)) {
            $preview['description'] = null;
            $author = '';
        }
        if ($author !== '' && ! str_starts_with($author, '@')) {
            // oEmbed author_name is usually the display/unique id without @.
            if (preg_match('/^[A-Za-z0-9._]+$/', $author) === 1) {
                $preview['description'] = '@'.$author;
            }
        }
        $preview['site_name'] = 'TikTok';
        $preview['source'] = 'TikTok';

        return $preview;
    }

    private function isTikTokHost(string $host): bool
    {
        $host = preg_replace('/^www\./', '', strtolower($host)) ?: $host;

        return $host === 'tiktok.com'
            || str_ends_with($host, '.tiktok.com')
            || $host === 'vm.tiktok.com'
            || $host === 'vt.tiktok.com'
            || $host === 'm.tiktok.com';
    }

    private function isTikTokShortOrMobileLink(string $url): bool
    {
        $host = preg_replace('/^www\./', '', strtolower((string) parse_url($url, PHP_URL_HOST))) ?: '';
        $path = (string) parse_url($url, PHP_URL_PATH);
        if (in_array($host, ['vm.tiktok.com', 'vt.tiktok.com'], true)) {
            return true;
        }
        if ($host === 'm.tiktok.com' && preg_match('#^/v/\d+#', $path) === 1) {
            return true;
        }
        if ($this->isTikTokHost($host) && preg_match('#^/t/[A-Za-z0-9_-]+#', $path) === 1) {
            return true;
        }

        return false;
    }

    /**
     * Resolve any TikTok share URL to https://www.tiktok.com/@user/video/<id>
     * (or /video/<id>) with query strings removed. Walks Location headers manually
     * so a consent interstitial cannot replace the video id.
     */
    private function resolveTikTokCanonicalUrl(string $url): ?string
    {
        $normalized = $this->normalizeUrl($url);
        if ($normalized === null) {
            return null;
        }

        $fromSelf = $this->buildTikTokCanonicalFromAnyUrl($normalized);
        if ($fromSelf !== null) {
            return $fromSelf;
        }

        $current = $normalized;
        for ($i = 0; $i < 8; $i++) {
            try {
                $response = Http::timeout(8)
                    ->withHeaders([
                        'User-Agent' => self::BROWSER_UA,
                        'Accept' => 'text/html,application/xhtml+xml',
                    ])
                    ->withOptions(['allow_redirects' => false])
                    ->get($current);

                $locationHeader = $response->header('Location');
                $location = is_array($locationHeader) ? (string) ($locationHeader[0] ?? '') : (string) $locationHeader;
                if ($location !== '') {
                    $next = $this->absolutizeUrl($location, $current) ?? $this->normalizeUrl($location);
                    if (is_string($next) && $next !== '') {
                        $built = $this->buildTikTokCanonicalFromAnyUrl($next);
                        if ($built !== null) {
                            return $built;
                        }
                        // Keep walking — consent pages often still carry the id in Location.
                        if ($next !== $current) {
                            $current = $next;
                            continue;
                        }
                    }
                }

                if ($response->successful()) {
                    $html = substr((string) $response->body(), 0, self::MAX_HTML_BYTES);
                    $fromHtml = $this->extractTikTokCanonicalFromHtml($html);
                    if ($fromHtml !== null) {
                        return $fromHtml;
                    }
                    $built = $this->buildTikTokCanonicalFromAnyUrl($current);
                    if ($built !== null) {
                        return $built;
                    }
                }
                break;
            } catch (\Throwable $e) {
                Log::info('link_preview.tiktok_redirect_failed', ['url' => $current, 'error' => $e->getMessage()]);
                break;
            }
        }

        return $this->buildTikTokCanonicalFromAnyUrl($normalized)
            ?? $this->stripAllQueryParams($normalized);
    }

    /**
     * Build a clean canonical TikTok video URL from path/query fragments.
     * Supports /@user/video/<id>, /video/<id>, /v/<id>.html, share/video, item_id=.
     */
    private function buildTikTokCanonicalFromAnyUrl(string $url): ?string
    {
        $raw = trim($url);
        if ($raw === '') {
            return null;
        }
        // Consent interstitials often bury the video URL inside an encoded redirect=.
        $decoded = $raw;
        for ($i = 0; $i < 3; $i++) {
            $next = rawurldecode($decoded);
            if ($next === $decoded) {
                break;
            }
            $decoded = $next;
        }
        foreach ([$raw, $decoded] as $candidate) {
            if (preg_match('#/@([A-Za-z0-9._]+)/video/(\d+)#', $candidate, $m) === 1) {
                return 'https://www.tiktok.com/@'.$m[1].'/video/'.$m[2];
            }
            if (preg_match('#/(?:share/)?video/(\d+)#', $candidate, $m) === 1) {
                return 'https://www.tiktok.com/video/'.$m[1];
            }
            if (preg_match('#/v/(\d+)(?:\.html)?#', $candidate, $m) === 1) {
                return 'https://www.tiktok.com/video/'.$m[1];
            }
            if (preg_match('~[?&](?:item_id|aweme_id|video_id|share_item_id)=(\d+)~i', $candidate, $m) === 1) {
                return 'https://www.tiktok.com/video/'.$m[1];
            }
        }

        return null;
    }

    private function extractTikTokCanonicalFromHtml(string $html): ?string
    {
        if (preg_match('/<link[^>]+rel=["\']canonical["\'][^>]+href=["\']([^"\']+)["\']/i', $html, $m)
            || preg_match('/<meta[^>]+property=["\']og:url["\'][^>]+content=["\']([^"\']+)["\']/i', $html, $m)) {
            $canonical = $this->buildTikTokCanonicalFromAnyUrl((string) $this->normalizeUrl($m[1]));
            if ($canonical !== null) {
                return $canonical;
            }
        }
        if (preg_match('#https?://(?:www\.)?tiktok\.com/@[A-Za-z0-9._]+/video/\d+#', $html, $m) === 1) {
            return $this->buildTikTokCanonicalFromAnyUrl($m[0]);
        }

        return $this->buildTikTokCanonicalFromAnyUrl($html);
    }

    private function isTikTokVideoUrl(string $url): bool
    {
        return $this->buildTikTokCanonicalFromAnyUrl($url) !== null;
    }

    private function stripAllQueryParams(string $url): ?string
    {
        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return $this->normalizeUrl($url);
        }
        $built = $parts['scheme'].'://'.$parts['host'];
        if (! empty($parts['port'])) {
            $built .= ':'.$parts['port'];
        }
        $built .= $parts['path'] ?? '';

        return $this->normalizeUrl($built);
    }

    private function stripTrackingQueryParams(string $url): string
    {
        // TikTok canonicals drop the entire query string.
        if ($this->isTikTokHost((string) parse_url($url, PHP_URL_HOST))) {
            return $this->stripAllQueryParams($url) ?? $url;
        }
        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return $url;
        }
        $query = [];
        if (! empty($parts['query'])) {
            parse_str($parts['query'], $query);
            foreach (array_keys($query) as $key) {
                $lk = strtolower((string) $key);
                if (str_starts_with($lk, '_')
                    || in_array($lk, ['is_from_webapp', 'sender_device', 'share_app_id', 'share_link_id', 'utm_source', 'utm_medium', 'utm_campaign', 'igsh', 'igshid'], true)) {
                    unset($query[$key]);
                }
            }
        }
        $built = $parts['scheme'].'://'.$parts['host'];
        if (! empty($parts['port'])) {
            $built .= ':'.$parts['port'];
        }
        $built .= $parts['path'] ?? '';
        if ($query !== []) {
            $built .= '?'.http_build_query($query);
        }

        return $built;
    }

    /**
     * Parse TikTok page JSON blobs when oEmbed/OG are thin.
     *
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}|null
     */
    private function fetchTikTokEmbeddedPreview(string $url): ?array
    {
        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'User-Agent' => self::BROWSER_UA,
                    'Accept' => 'text/html,application/xhtml+xml',
                ])
                ->withOptions(['allow_redirects' => ['max' => 3]])
                ->get($url);
            if (! $response->successful()) {
                return null;
            }
            $html = substr((string) $response->body(), 0, self::MAX_HTML_BYTES);
            $meta = $this->parseTikTokEmbeddedJson($html);
            if ($meta === []) {
                return null;
            }
            $title = $this->cleanText($meta['title'] ?? null, 200);
            $author = $this->cleanText($meta['author'] ?? null, 300);
            $image = $this->normalizeUrl((string) ($meta['image'] ?? ''));
            if ($this->isGenericTikTokTitle($title) && $image === null) {
                return null;
            }

            return [
                'url' => $url,
                'title' => $this->isGenericTikTokTitle($title) ? null : $title,
                'description' => $author,
                'image_url' => $image && $this->isPublicHttpUrl($image) ? $image : null,
                'site_name' => 'TikTok',
                'source' => 'TikTok',
                'video_url' => null,
                'is_direct_video' => false,
            ];
        } catch (\Throwable $e) {
            Log::info('link_preview.tiktok_embedded_failed', ['url' => $url, 'error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * @return array{title?: string, author?: string, image?: string}
     */
    private function parseTikTokEmbeddedJson(string $html): array
    {
        $out = [];
        $blobs = [];
        if (preg_match('/<script[^>]*id=["\']__UNIVERSAL_DATA_FOR_REHYDRATION__["\'][^>]*>(.*?)<\/script>/is', $html, $m)) {
            $blobs[] = $m[1];
        }
        if (preg_match('/<script[^>]*id=["\']SIGI_STATE["\'][^>]*>(.*?)<\/script>/is', $html, $m)) {
            $blobs[] = $m[1];
        }
        foreach ($blobs as $raw) {
            $decoded = json_decode(html_entity_decode(trim($raw), ENT_QUOTES | ENT_HTML5, 'UTF-8'), true);
            if (! is_array($decoded)) {
                continue;
            }
            $this->collectTikTokMetaFromJson($decoded, $out);
            if (! empty($out['title']) && ! empty($out['image'])) {
                break;
            }
        }

        return $out;
    }

    /**
     * @param  array<mixed>  $node
     * @param  array{title?: string, author?: string, image?: string}  $out
     */
    private function collectTikTokMetaFromJson(array $node, array &$out): void
    {
        foreach ($node as $key => $value) {
            if (is_array($value)) {
                if ($key === 'itemInfo' || $key === 'itemStruct' || $key === 'videoData') {
                    $desc = $value['desc'] ?? $value['description'] ?? $value['itemStruct']['desc'] ?? null;
                    if (empty($out['title']) && is_string($desc) && trim($desc) !== '') {
                        $out['title'] = trim($desc);
                    }
                    $author = $value['author']['uniqueId']
                        ?? $value['author']['nickname']
                        ?? $value['authorMeta']['name']
                        ?? $value['itemStruct']['author']['uniqueId']
                        ?? null;
                    if (empty($out['author']) && is_string($author) && trim($author) !== '') {
                        $out['author'] = trim($author);
                    }
                    $cover = $value['video']['cover']
                        ?? $value['video']['originCover']
                        ?? $value['covers']['default']
                        ?? $value['itemStruct']['video']['cover']
                        ?? null;
                    if (empty($out['image']) && is_string($cover) && trim($cover) !== '') {
                        $out['image'] = trim($cover);
                    }
                }
                $this->collectTikTokMetaFromJson($value, $out);
            }
        }
    }

    /**
     * @param  array<string, mixed>|null  $base
     * @param  array<string, mixed>|null  $fill
     * @return array<string, mixed>|null
     */
    private function mergePreviewFields(?array $base, ?array $fill): ?array
    {
        if ($base === null) {
            return $fill;
        }
        if ($fill === null) {
            return $base;
        }
        foreach (['title', 'description', 'image_url', 'site_name', 'video_url'] as $field) {
            if (empty($base[$field]) && ! empty($fill[$field])) {
                $base[$field] = $fill[$field];
            }
        }
        // Prefer a real OG caption over a generic oEmbed title when the image came from OG.
        if (! empty($fill['title']) && (
            $this->isGenericInstagramTitle((string) ($base['title'] ?? ''))
            || $this->isGenericTikTokTitle((string) ($base['title'] ?? ''))
        )) {
            $base['title'] = $fill['title'];
        }
        if (! empty($fill['description']) && (
            empty($base['description'])
            || $this->isGenericInstagramTitle((string) $base['description'])
            || $this->isGenericTikTokTitle((string) $base['description'])
        )) {
            $base['description'] = $fill['description'];
        }
        if (! empty($fill['site_name'])) {
            $base['site_name'] = $fill['site_name'];
            $base['source'] = $this->sourceLabel((string) ($base['url'] ?? ''), $fill['site_name']);
        }
        $base['is_direct_video'] = (bool) ($base['is_direct_video'] ?? false) || (bool) ($fill['is_direct_video'] ?? false);

        return $base;
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, is_direct_video: bool}
     */
    private function directVideoPreview(string $url): array
    {
        return [
            'url' => $url,
            'title' => 'Video',
            'description' => null,
            'image_url' => null,
            'site_name' => null,
            'source' => $this->sourceLabel($url, null),
            'video_url' => $url,
            'is_direct_video' => true,
        ];
    }

    public function isDirectVideoUrl(string $url): bool
    {
        $noHash = explode('#', $url, 2)[0];
        if (preg_match('/\.(mp4|m4v|webm|mov|m3u8)(?:$|[\/?#])/i', $noHash) === 1) {
            return true;
        }

        return preg_match('/[?&](?:format|type|ext|mime)=(?:mp4|m3u8|m4v|webm|video(?:\/mp4)?)(?:&|$)/i', $noHash) === 1;
    }

    private function playableMediaUrl(string $candidate, string $base): ?string
    {
        $resolved = $this->absolutizeUrl($candidate, $base);
        if ($resolved === null || ! $this->isPublicHttpUrl($resolved) || ! $this->isDirectVideoUrl($resolved)) {
            return null;
        }

        return $resolved;
    }

    private function instagramSharePrompt(string $url): string
    {
        $path = strtolower((string) parse_url($url, PHP_URL_PATH));
        if (str_contains($path, '/stories/')) {
            return 'Check out my Instagram story';
        }
        if (preg_match('#/(reel|reels|tv)(/|$)#', $path) === 1) {
            return 'Check out my Instagram reel';
        }
        if (preg_match('#/(p|share)(/|$)#', $path) === 1) {
            return 'Check out my Instagram post';
        }

        return 'Check out my Instagram';
    }

    private function isInstagramHost(string $host): bool
    {
        $host = preg_replace('/^www\./', '', strtolower($host)) ?: $host;

        return $host === 'instagram.com'
            || str_ends_with($host, '.instagram.com')
            || $host === 'instagr.am';
    }

    private function isTwitterHost(string $host): bool
    {
        $host = preg_replace('/^www\./', '', strtolower($host)) ?: $host;

        return $host === 'twitter.com'
            || str_ends_with($host, '.twitter.com')
            || $host === 'x.com'
            || str_ends_with($host, '.x.com');
    }

    private function preferBotUserAgents(string $host): bool
    {
        $host = preg_replace('/^www\./', '', strtolower($host)) ?: $host;

        return $this->isInstagramHost($host)
            || $this->isTwitterHost($host)
            || str_contains($host, 'facebook.com')
            || str_contains($host, 'fb.com')
            || str_contains($host, 'threads.net');
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}|null
     */
    private function fetchOpenGraph(string $url, bool $useBotAgents = false): ?array
    {
        $userAgents = $useBotAgents
            ? [self::BOT_UA_FACEBOOK, self::BOT_UA_TWITTER, self::UA]
            : [self::UA];

        foreach ($userAgents as $userAgent) {
            $parsed = $this->fetchOpenGraphWithUserAgent($url, $userAgent);
            if ($parsed !== null && (! empty($parsed['image_url']) || ! empty($parsed['title']) || ! empty($parsed['description']))) {
                return $parsed;
            }
        }

        return null;
    }

    /**
     * @return array{url: string, title: ?string, description: ?string, image_url: ?string, site_name: ?string, source: string, video_url: ?string, is_direct_video: bool}|null
     */
    private function fetchOpenGraphWithUserAgent(string $url, string $userAgent): ?array
    {
        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'User-Agent' => $userAgent,
                    'Accept' => 'text/html,application/xhtml+xml',
                    'Accept-Language' => 'en-US,en;q=0.9',
                ])
                ->withOptions(['allow_redirects' => ['max' => 3]])
                ->get($url);
            if (! $response->successful()) {
                return null;
            }
            $html = substr((string) $response->body(), 0, self::MAX_HTML_BYTES);
            if ($html === '') {
                return null;
            }

            $finalUrl = $this->normalizeUrl((string) $response->effectiveUri()) ?: $url;
            $og = $this->parseMeta($html);
            $ld = $this->parseJsonLd($html);

            $title = $this->cleanText(
                $og['og:title']
                    ?? $og['twitter:title']
                    ?? ($ld['headline'] ?? null)
                    ?? ($ld['name'] ?? null)
                    ?? ($ld['caption'] ?? null)
                    ?? $this->parseHtmlTitle($html),
                200
            );
            $description = $this->cleanText(
                $og['og:description']
                    ?? $og['twitter:description']
                    ?? $og['description']
                    ?? ($ld['description'] ?? null)
                    ?? ($ld['caption'] ?? null)
                    ?? ($ld['author'] ?? null),
                300
            );
            $siteName = $this->cleanText(
                $og['og:site_name']
                    ?? $og['application-name']
                    ?? ($ld['publisher'] ?? null),
                80
            );
            $image = $this->absolutizeUrl((string) (
                $og['og:image:secure_url']
                ?? $og['og:image']
                ?? $og['og:image:url']
                ?? $og['twitter:image']
                ?? $og['twitter:image:src']
                ?? ($ld['image'] ?? '')
            ), $finalUrl);
            $video = $this->playableMediaUrl(
                (string) ($og['og:video:secure_url'] ?? $og['og:video:url'] ?? $og['og:video'] ?? $og['twitter:player:stream'] ?? ($ld['contentUrl'] ?? '')),
                $finalUrl
            );

            // Reject Instagram login walls that only expose the brand name.
            if ($this->isInstagramHost((string) parse_url($url, PHP_URL_HOST))) {
                if ($this->isGenericInstagramTitle((string) $title) && $image === null) {
                    return null;
                }
                if ($title !== null && $this->isGenericInstagramTitle($title) && $image !== null) {
                    if ($description && ! $this->isGenericInstagramTitle($description)) {
                        $title = $description;
                    } elseif (! empty($ld['author'])) {
                        $title = $ld['author'];
                    }
                    $title = $this->cleanText($title, 200);
                }
                $siteName = $siteName ?: 'Instagram';
            }

            if ($title === null && $description === null && $siteName === null && $image === null && $video === null) {
                return null;
            }

            return [
                'url' => $url,
                'title' => $title,
                'description' => $description,
                'image_url' => $image && $this->isPublicHttpUrl($image) ? $image : null,
                'site_name' => $siteName,
                'source' => $this->sourceLabel($url, $siteName),
                'video_url' => $video,
                'is_direct_video' => $video !== null,
            ];
        } catch (\Throwable $e) {
            Log::info('link_preview.og_failed', ['url' => $url, 'error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * Flatten common JSON-LD SocialMediaPosting / ImageObject / VideoObject fields.
     *
     * @return array<string, string>
     */
    private function parseJsonLd(string $html): array
    {
        $out = [];
        if (preg_match_all('/<script\b[^>]*type=["\']application\/ld\+json["\'][^>]*>(.*?)<\/script>/is', $html, $blocks) < 1) {
            return $out;
        }

        foreach ($blocks[1] as $raw) {
            $decoded = json_decode(html_entity_decode(trim($raw), ENT_QUOTES | ENT_HTML5, 'UTF-8'), true);
            if (! is_array($decoded)) {
                continue;
            }
            $nodes = isset($decoded[0]) ? $decoded : [$decoded];
            if (isset($decoded['@graph']) && is_array($decoded['@graph'])) {
                $nodes = $decoded['@graph'];
            }
            foreach ($nodes as $node) {
                if (! is_array($node)) {
                    continue;
                }
                foreach (['headline', 'name', 'caption', 'description', 'contentUrl'] as $key) {
                    if (empty($out[$key]) && isset($node[$key]) && is_string($node[$key]) && trim($node[$key]) !== '') {
                        $out[$key] = trim($node[$key]);
                    }
                }
                if (empty($out['image'])) {
                    $image = $node['image'] ?? $node['thumbnailUrl'] ?? null;
                    if (is_string($image) && trim($image) !== '') {
                        $out['image'] = trim($image);
                    } elseif (is_array($image)) {
                        if (isset($image['url']) && is_string($image['url'])) {
                            $out['image'] = trim($image['url']);
                        } elseif (isset($image[0]) && is_string($image[0])) {
                            $out['image'] = trim($image[0]);
                        } elseif (isset($image[0]['url']) && is_string($image[0]['url'])) {
                            $out['image'] = trim($image[0]['url']);
                        }
                    }
                }
                if (empty($out['author'])) {
                    $author = $node['author'] ?? null;
                    if (is_string($author) && trim($author) !== '') {
                        $out['author'] = trim($author);
                    } elseif (is_array($author) && isset($author['name']) && is_string($author['name'])) {
                        $out['author'] = trim($author['name']);
                    }
                }
                if (empty($out['publisher'])) {
                    $publisher = $node['publisher'] ?? null;
                    if (is_string($publisher) && trim($publisher) !== '') {
                        $out['publisher'] = trim($publisher);
                    } elseif (is_array($publisher) && isset($publisher['name']) && is_string($publisher['name'])) {
                        $out['publisher'] = trim($publisher['name']);
                    }
                }
            }
        }

        return $out;
    }

    /**
     * Cache Instagram/TikTok CDN thumbnails locally so hotlink tokens do not die mid-story.
     *
     * @param  array<string, mixed>  $preview
     * @return array<string, mixed>
     */
    private function proxyThumbnailIfNeeded(array $preview): array
    {
        $imageUrl = isset($preview['image_url']) && is_string($preview['image_url']) ? $preview['image_url'] : null;
        if ($imageUrl === null || ! $this->isPublicHttpUrl($imageUrl)) {
            return $preview;
        }
        $host = strtolower((string) parse_url($imageUrl, PHP_URL_HOST));
        if (! $this->shouldProxyThumbnailHost($host)) {
            return $preview;
        }

        try {
            $this->cleanupExpiredThumbnails();
            $ext = $this->guessImageExtension($imageUrl);
            $relative = 'link-previews/'.sha1($imageUrl).'.'.$ext;
            $disk = Storage::disk('public');
            if (! $disk->exists($relative)) {
                $response = Http::timeout(10)
                    ->withHeaders([
                        'User-Agent' => self::BOT_UA_FACEBOOK,
                        'Accept' => 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                        'Referer' => (string) ($preview['url'] ?? 'https://www.instagram.com/'),
                    ])
                    ->get($imageUrl);
                if (! $response->successful()) {
                    return $preview;
                }
                $body = $response->body();
                if ($body === '' || strlen($body) > self::MAX_THUMB_BYTES) {
                    return $preview;
                }
                $contentType = strtolower((string) $response->header('Content-Type'));
                if ($contentType !== '' && ! str_starts_with($contentType, 'image/') && ! str_contains($contentType, 'octet-stream')) {
                    return $preview;
                }
                $disk->makeDirectory('link-previews');
                $disk->put($relative, $body);
            }
            $proxied = $disk->url($relative);
            if (is_string($proxied) && $proxied !== '') {
                $preview['image_url'] = $proxied;
            }
        } catch (\Throwable $e) {
            Log::info('link_preview.thumb_proxy_failed', ['url' => $imageUrl, 'error' => $e->getMessage()]);
        }

        return $preview;
    }

    private function shouldProxyThumbnailHost(string $host): bool
    {
        $host = preg_replace('/^www\./', '', strtolower($host)) ?: $host;

        return str_contains($host, 'cdninstagram.com')
            || str_contains($host, 'fbcdn.net')
            || str_contains($host, 'instagram.com')
            || str_contains($host, 'tiktokcdn')
            || str_contains($host, 'tiktok.com')
            || str_contains($host, 'ttwstatic.com')
            || str_contains($host, 'musical.ly');
    }

    private function guessImageExtension(string $url): string
    {
        $path = strtolower((string) parse_url($url, PHP_URL_PATH));
        foreach (['jpg', 'jpeg', 'png', 'webp', 'gif'] as $ext) {
            if (str_ends_with($path, '.'.$ext)) {
                return $ext === 'jpeg' ? 'jpg' : $ext;
            }
        }

        return 'jpg';
    }

    private function cleanupExpiredThumbnails(): void
    {
        try {
            $disk = Storage::disk('public');
            if (! $disk->exists('link-previews')) {
                return;
            }
            $cutoff = time() - self::CACHE_TTL_SECONDS;
            foreach ($disk->files('link-previews') as $file) {
                $full = $disk->path($file);
                if (is_file($full) && filemtime($full) < $cutoff) {
                    $disk->delete($file);
                }
            }
        } catch (\Throwable $e) {
            // Best-effort cleanup — never fail the preview.
        }
    }

    private function plainTextFromOEmbedHtml(string $html): ?string
    {
        if ($html === '') {
            return null;
        }
        $text = trim(html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8'));

        return $text !== '' ? $text : null;
    }

    /**
     * @return array<string, string>
     */
    private function parseMeta(string $html): array
    {
        $out = [];
        if (preg_match_all('/<meta\b[^>]*>/i', $html, $tags) < 1) {
            return $out;
        }
        foreach ($tags[0] as $tag) {
            $property = null;
            $content = null;
            if (preg_match('/(?:property|name)\s*=\s*["\']([^"\']+)["\']/i', $tag, $m)) {
                $property = strtolower(trim($m[1]));
            }
            if (preg_match('/content\s*=\s*["\']([^"\']*)["\']/i', $tag, $m)) {
                $content = html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
            }
            if ($property && $content !== null && $content !== '' && ! isset($out[$property])) {
                $out[$property] = $content;
            }
        }

        return $out;
    }

    private function parseHtmlTitle(string $html): ?string
    {
        if (preg_match('/<title[^>]*>(.*?)<\/title>/is', $html, $m)) {
            return html_entity_decode(trim(strip_tags($m[1])), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        }

        return null;
    }

    private function sourceLabel(string $url, ?string $siteName): string
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));
        $host = preg_replace('/^www\./', '', $host) ?: $host;
        if (str_contains($host, 'youtube.com') || $host === 'youtu.be') {
            return 'YouTube';
        }
        if (str_contains($host, 'tiktok.com')) {
            return 'TikTok';
        }
        if (str_contains($host, 'instagram.com') || $host === 'instagr.am') {
            return 'Instagram';
        }
        if ($this->isTwitterHost($host)) {
            return 'X';
        }
        if (str_contains($host, 'vimeo.com')) {
            return 'Vimeo';
        }
        if (is_string($siteName) && trim($siteName) !== '') {
            return trim($siteName);
        }

        return $host !== '' ? $host : 'Link';
    }

    private function normalizeUrl(string $url): ?string
    {
        $url = trim($url);
        if ($url === '') {
            return null;
        }
        if (! preg_match('#^https?://#i', $url)) {
            return null;
        }
        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['host'])) {
            return null;
        }

        return $url;
    }

    private function absolutizeUrl(string $maybeRelative, string $base): ?string
    {
        $maybeRelative = trim($maybeRelative);
        if ($maybeRelative === '') {
            return null;
        }
        if (preg_match('#^https?://#i', $maybeRelative)) {
            return $this->normalizeUrl($maybeRelative);
        }
        $baseParts = parse_url($base);
        if (! is_array($baseParts) || empty($baseParts['scheme']) || empty($baseParts['host'])) {
            return null;
        }
        $origin = $baseParts['scheme'].'://'.$baseParts['host'];
        if (! empty($baseParts['port'])) {
            $origin .= ':'.$baseParts['port'];
        }
        if (str_starts_with($maybeRelative, '//')) {
            return $this->normalizeUrl($baseParts['scheme'].':'.$maybeRelative);
        }
        if (str_starts_with($maybeRelative, '/')) {
            return $this->normalizeUrl($origin.$maybeRelative);
        }

        return $this->normalizeUrl($origin.'/'.$maybeRelative);
    }

    private function isPublicHttpUrl(string $url): bool
    {
        $parts = parse_url($url);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (! in_array($scheme, ['http', 'https'], true) || $host === '') {
            return false;
        }
        if ($host === 'localhost' || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
            return false;
        }
        if (filter_var($host, FILTER_VALIDATE_IP)) {
            return filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
        }

        return true;
    }

    /**
     * Keep already-proxied `/storage/link-previews/*` thumbs (including LAN/dev hosts).
     * Those fail {@see isPublicHttpUrl} but are safe app-local media.
     */
    private function normalizeClientImageUrl(string $raw): ?string
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }

        if (preg_match('~^/storage/link-previews/[^?\s#]+~i', $raw)) {
            return explode('?', $raw, 2)[0];
        }

        if (preg_match('~https?://[^/\s]+(/storage/link-previews/[^?\s#]+)~i', $raw, $match)) {
            return $match[1];
        }

        $image = $this->normalizeUrl($raw);
        if ($image && $this->isPublicHttpUrl($image)) {
            return $image;
        }

        return null;
    }

    private function cleanText(mixed $value, int $max): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $text = trim(preg_replace('/\s+/', ' ', $value) ?? '');
        if ($text === '') {
            return null;
        }
        if (mb_strlen($text) > $max) {
            $text = rtrim(mb_substr($text, 0, $max - 1)).'…';
        }

        return $text;
    }
}
