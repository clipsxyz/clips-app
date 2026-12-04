<?php

namespace App\Services;

use App\Models\Post;
use App\Models\User;
use App\Support\LocationHierarchy;
use Carbon\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

class GazetteerRssIngestionService
{
    /**
     * Google News geo section for a place (city or country).
     * Example: Japan → /rss/headlines/section/geo/Japan?...
     */
    public static function googleNewsGeoRssUrl(string $place): string
    {
        $place = trim($place);
        if ($place === '') {
            throw new \InvalidArgumentException('Place name is required for Google News geo RSS.');
        }

        return 'https://news.google.com/rss/headlines/section/geo/'
            .rawurlencode($place)
            .'?hl=en-US&gl=US&ceid=US:en';
    }

    /**
     * Quoted recent-search fallback when the geo section is empty or redirects away.
     */
    public static function googleNewsSearchRssUrl(string $place): string
    {
        $place = trim($place);
        if ($place === '') {
            throw new \InvalidArgumentException('Place name is required for Google News search RSS.');
        }

        return 'https://news.google.com/rss/search?q='
            .rawurlencode('"'.$place.'" when:2d')
            .'&hl=en-US&gl=US&ceid=US:en';
    }

    /**
     * Build the preferred Google News RSS URL for a country ISO-3166 alpha-2 code.
     * Uses the geo endpoint for the country name (search URL is stored as fallback).
     */
    public static function googleNewsRssUrl(string $iso2): string
    {
        $code = strtoupper(trim($iso2));
        if (! preg_match('/^[A-Z]{2}$/', $code)) {
            throw new \InvalidArgumentException('Country ISO code must be a 2-letter value.');
        }

        $labels = config('gazetteer_news.country_labels', []);
        $place = (string) ($labels[$code] ?? $code);

        return self::googleNewsGeoRssUrl($place);
    }

    /**
     * @param  list<string>  $isoCodes
     * @return list<array<string,mixed>>
     */
    public static function googleNewsFeedsForCountries(array $isoCodes): array
    {
        $labels = config('gazetteer_news.country_labels', []);
        $feeds = [];
        foreach ($isoCodes as $iso) {
            $code = strtoupper(trim((string) $iso));
            if (! preg_match('/^[A-Z]{2}$/', $code)) {
                continue;
            }
            $label = (string) ($labels[$code] ?? $code);
            $feeds[] = [
                'key' => 'google-news-'.strtolower($code),
                'label' => 'Google News '.$label,
                'url' => self::googleNewsGeoRssUrl($label),
                'fallback_url' => self::googleNewsSearchRssUrl($label),
                'publisher' => 'Google News',
                'location_hint' => $label,
                'country_iso' => $code,
                'target_place' => $label,
            ];
        }

        return $feeds;
    }

    /**
     * Build Google News geo/search feeds for arbitrary place names (city, region, country).
     *
     * @param  list<string>  $places
     * @return list<array<string,mixed>>
     */
    public static function googleNewsFeedsForPlaces(array $places): array
    {
        $feeds = [];
        foreach ($places as $place) {
            $label = trim((string) $place);
            if ($label === '') {
                continue;
            }
            $normalized = \App\Support\LocationHierarchy::normalize($label);
            $countryIso = null;
            if (\App\Support\LocationHierarchy::isCountry($normalized)) {
                $countryIso = (new self)->inferCountryIso2($label);
            } elseif (\App\Support\LocationHierarchy::isRegion($normalized)) {
                $parent = \App\Support\LocationHierarchy::countryForCity($normalized)
                    ?? \App\Support\LocationHierarchy::countryForCity($label);
                if (is_string($parent) && $parent !== '') {
                    $countryIso = (new self)->inferCountryIso2($parent)
                        ?? strtoupper(strlen($parent) === 2 ? $parent : '');
                    if ($countryIso === '' && in_array($parent, ['usa', 'united states'], true)) {
                        $countryIso = 'US';
                    }
                }
                if ($countryIso === null && in_array($normalized, ['california', 'texas', 'florida', 'new york', 'washington', 'illinois', 'massachusetts', 'georgia'], true)) {
                    $countryIso = 'US';
                }
            } else {
                $parentRegion = \App\Support\LocationHierarchy::regionForCity($normalized);
                $parentCountry = \App\Support\LocationHierarchy::countryForCity($normalized);
                if (is_string($parentCountry) && $parentCountry !== '') {
                    $countryIso = (new self)->inferCountryIso2($parentCountry);
                    if ($countryIso === null && in_array($parentCountry, ['usa', 'united states'], true)) {
                        $countryIso = 'US';
                    }
                }
                if ($countryIso === null && $parentRegion !== null
                    && in_array($parentRegion, ['california', 'texas', 'florida', 'new york', 'washington', 'illinois', 'massachusetts', 'georgia'], true)) {
                    $countryIso = 'US';
                }
            }

            $feeds[] = [
                'key' => 'google-news-'.\Illuminate\Support\Str::slug($label),
                'label' => 'Google News '.$label,
                'url' => self::googleNewsGeoRssUrl($label),
                'fallback_url' => self::googleNewsSearchRssUrl($label),
                'publisher' => 'Google News',
                'location_hint' => $label,
                'country_iso' => $countryIso,
                'target_place' => $label,
            ];
        }

        return $feeds;
    }

    /**
     * @param  array{dry_run?: bool, limit?: int|null, countries?: list<string>, places?: list<string>}  $options
     * @return array{created:int, skipped:int, scanned:int, dry_run:bool, items:list<array<string,mixed>>}
     */
    public function ingest(array $options = []): array
    {
        $dryRun = (bool) ($options['dry_run'] ?? false);
        $limit = $options['limit'] ?? null;
        $limit = is_numeric($limit) ? max(1, (int) $limit) : null;
        $countryCodes = array_values(array_filter(array_map(
            static fn ($code) => strtoupper(trim((string) $code)),
            is_array($options['countries'] ?? null) ? $options['countries'] : []
        )));
        $places = array_values(array_filter(array_map(
            static fn ($place) => trim((string) $place),
            is_array($options['places'] ?? null) ? $options['places'] : []
        )));
        if ($places !== []) {
            $feeds = self::googleNewsFeedsForPlaces($places);
        } elseif ($countryCodes !== []) {
            $feeds = self::googleNewsFeedsForCountries($countryCodes);
        } else {
            $feeds = array_values(array_filter(
                config('gazetteer_news.feeds', []),
                static fn ($feed) => is_array($feed) && trim((string) ($feed['url'] ?? '')) !== ''
            ));
        }
        $items = [];
        $created = 0;
        $skipped = 0;
        $scanned = 0;
        $accepted = 0;
        /** @var array<string, true> */
        $seenContentFingerprints = [];

        // Round-robin across feeds so a small --limit can mix Irish image cards
        // with global coverage and direct .mp4 video enclosures.
        $queues = [];
        foreach ($feeds as $feed) {
            $queues[] = [
                'feed' => $feed,
                'items' => $this->fetchFeedItems($feed),
                'index' => 0,
            ];
        }

        $progressed = true;
        while ($progressed && ($limit === null || $accepted < $limit)) {
            $progressed = false;
            foreach ($queues as &$queue) {
                if ($limit !== null && $accepted >= $limit) {
                    break;
                }
                while ($queue['index'] < count($queue['items'])) {
                    $feedItem = $queue['items'][$queue['index']];
                    $queue['index']++;
                    $scanned++;
                    $progressed = true;

                    $dedupe = $this->dedupeKeys($feedItem);
                    if ($this->alreadyImported($dedupe)) {
                        $skipped++;
                        continue;
                    }

                    $cheapSkip = $this->cheapSkipReasonBeforeLlm($feedItem);
                    if ($cheapSkip !== null) {
                        $skipped++;
                        $items[] = [
                            'title' => $feedItem['title'] ?? '',
                            'status' => 'skipped',
                            'reason' => $cheapSkip,
                        ];
                        continue;
                    }

                    if ($this->alreadySeenContent($feedItem, $seenContentFingerprints)) {
                        $skipped++;
                        $items[] = [
                            'title' => $feedItem['title'] ?? '',
                            'status' => 'skipped',
                            'reason' => 'duplicate_content',
                        ];
                        continue;
                    }

                    $classified = $this->classifyStory($feedItem, $queue['feed']);
                    if ($classified === null) {
                        $skipped++;
                        $items[] = [
                            'title' => $feedItem['title'],
                            'status' => 'skipped',
                            'reason' => 'classification_failed',
                        ];
                        continue;
                    }

                    $confidence = strtolower((string) ($classified['confidence'] ?? 'low'));
                    if ($confidence === 'low') {
                        $skipped++;
                        $items[] = [
                            'title' => $feedItem['title'],
                            'status' => 'skipped',
                            'reason' => 'low_geo_confidence',
                            'location_label' => $classified['location_label'] ?? null,
                            'location_national' => $classified['location_national'] ?? null,
                            'country_iso2' => $classified['country_iso2'] ?? null,
                            'confidence' => $confidence,
                        ];
                        continue;
                    }

                    if (! $this->matchesTargetLocation($classified, $queue['feed'])) {
                        $skipped++;
                        $items[] = [
                            'title' => $feedItem['title'],
                            'status' => 'skipped',
                            'reason' => 'target_location_mismatch',
                            'location_label' => $classified['location_label'] ?? null,
                            'location_national' => $classified['location_national'] ?? null,
                            'country_iso2' => $classified['country_iso2'] ?? null,
                            'confidence' => $confidence,
                        ];
                        continue;
                    }

                    $payload = $this->buildPostPayload($classified, $feedItem, $queue['feed']);
                    $items[] = [
                        'title' => $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? '')),
                        'status' => $dryRun ? 'dry_run' : 'created',
                        'location_label' => $payload['location_label'],
                        'location_local' => $payload['location_local'] ?? null,
                        'location_regional' => $payload['location_regional'] ?? null,
                        'location_national' => $payload['location_national'] ?? null,
                        'country_iso2' => $classified['country_iso2'] ?? null,
                        'confidence' => $confidence,
                        'latitude' => $payload['latitude'] ?? null,
                        'longitude' => $payload['longitude'] ?? null,
                        'source_url' => $payload['source_url'],
                        'source_publisher' => $payload['source_publisher'],
                        'media_type' => $payload['media_type'] ?? null,
                        'media_url' => $payload['media_url'] ?? null,
                        'thumbnail_url' => $payload['thumbnail_url'] ?? null,
                        'caption_preview' => mb_substr((string) ($payload['caption'] ?? ''), 0, 180),
                    ];
                    $accepted++;

                    if (! $dryRun) {
                        $author = $this->curatorUser();
                        $payload['user_id'] = $author->id;
                        $payload['user_handle'] = $author->handle;
                        Post::create($payload);
                        $created++;
                    }
                    break;
                }
            }
            unset($queue);
        }

        if (! $dryRun && $created > 0) {
            $author = $this->curatorUser();
            $author->forceFill([
                'posts_count' => (int) $author->posts()->count(),
            ])->save();
        }

        return [
            'created' => $created,
            'skipped' => $skipped,
            'scanned' => $scanned,
            'dry_run' => $dryRun,
            'items' => $items,
        ];
    }

    /**
     * @param  array<string,mixed>  $feed
     * @return list<array<string,mixed>>
     */
    private function fetchFeedItems(array $feed): array
    {
        $urls = array_values(array_filter([
            trim((string) ($feed['url'] ?? '')),
            trim((string) ($feed['fallback_url'] ?? '')),
        ]));
        if ($urls === []) {
            return [];
        }

        foreach ($urls as $url) {
            $xml = $this->loadFeedXml($url);
            if ($xml === null) {
                continue;
            }
            $root = strtolower($xml->getName());
            $items = $root === 'feed'
                ? $this->parseAtomFeed($xml, $feed)
                : $this->parseRssFeed($xml, $feed);
            if ($items !== []) {
                return $items;
            }
        }

        return [];
    }

    private function loadFeedXml(string $url): ?\SimpleXMLElement
    {
        try {
            $response = Http::timeout((int) config('gazetteer_news.http.timeout_seconds', 12))
                ->withOptions(['allow_redirects' => true])
                ->withHeaders(['User-Agent' => (string) config('gazetteer_news.http.user_agent', 'GazetteerCuratedNews/1.0')])
                ->get($url);
        } catch (\Throwable) {
            return null;
        }

        if (! $response->ok()) {
            return null;
        }

        $xml = @simplexml_load_string($response->body(), 'SimpleXMLElement', LIBXML_NOCDATA);

        return $xml === false ? null : $xml;
    }

    /**
     * @param  array<string,mixed>  $feed
     * @return list<array<string,mixed>>
     */
    private function parseRssFeed(\SimpleXMLElement $xml, array $feed): array
    {
        $items = [];
        $nodes = $xml->channel->item ?? $xml->item ?? [];
        foreach ($nodes as $node) {
            $title = trim((string) ($node->title ?? ''));
            if ($title === '') {
                continue;
            }
            $link = $this->normalizeUrl((string) ($node->link ?? ''));
            $guid = trim((string) ($node->guid ?? ''));
            $descriptionHtml = (string) ($node->description ?? '');
            $contentEncoded = '';
            $contentNs = $node->children('content', true);
            if (isset($contentNs->encoded)) {
                $contentEncoded = (string) $contentNs->encoded;
            }
            $description = trim(strip_tags($descriptionHtml));
            $contentText = trim(strip_tags($contentEncoded));
            $publishedAt = $this->parseDate((string) ($node->pubDate ?? ''));
            $media = $this->extractRssMedia($node);
            $items[] = [
                'guid' => $guid !== '' ? mb_substr($guid, 0, 255) : $this->fallbackGuid($title, $link, $publishedAt),
                'title' => $title,
                'description' => $description,
                'content_encoded' => $contentText,
                'description_html' => $descriptionHtml,
                'content_html' => $contentEncoded,
                'url' => $link,
                'published_at' => $publishedAt,
                'media_url' => $media['media_url'],
                'media_type' => $media['media_type'],
                'thumbnail_url' => $media['thumbnail_url'],
                'image_url' => $media['image_url']
                    ?? $media['thumbnail_url']
                    ?? ($media['media_type'] === 'image' ? $media['media_url'] : null),
                'feed_label' => (string) ($feed['label'] ?? ''),
                'publisher' => (string) ($feed['publisher'] ?? ($xml->channel->title ?? '')),
                'location_hint' => (string) ($feed['location_hint'] ?? ''),
            ];
        }

        return $items;
    }

    /**
     * @param  array<string,mixed>  $feed
     * @return list<array<string,mixed>>
     */
    private function parseAtomFeed(\SimpleXMLElement $xml, array $feed): array
    {
        $items = [];
        $namespaces = $xml->getNamespaces(true);
        foreach ($xml->entry ?? [] as $entry) {
            $title = trim((string) ($entry->title ?? ''));
            if ($title === '') {
                continue;
            }
            $link = '';
            foreach ($entry->link ?? [] as $linkNode) {
                $href = trim((string) ($linkNode['href'] ?? ''));
                $rel = trim((string) ($linkNode['rel'] ?? 'alternate'));
                if ($href !== '' && ($rel === '' || $rel === 'alternate')) {
                    $link = $href;
                    break;
                }
            }
            $summaryHtml = (string) ($entry->summary ?? '');
            $contentHtml = (string) ($entry->content ?? '');
            $summary = trim(strip_tags($summaryHtml !== '' ? $summaryHtml : $contentHtml));
            $publishedAt = $this->parseDate((string) ($entry->updated ?? $entry->published ?? ''));
            $media = $this->extractAtomMedia($entry, $namespaces, $summaryHtml.' '.$contentHtml);
            $items[] = [
                'guid' => mb_substr(trim((string) ($entry->id ?? '')) ?: $this->fallbackGuid($title, $link, $publishedAt), 0, 255),
                'title' => $title,
                'description' => $summary,
                'url' => $this->normalizeUrl($link),
                'published_at' => $publishedAt,
                'media_url' => $media['media_url'],
                'media_type' => $media['media_type'],
                'thumbnail_url' => $media['thumbnail_url'],
                'image_url' => $media['image_url']
                    ?? $media['thumbnail_url']
                    ?? ($media['media_type'] === 'image' ? $media['media_url'] : null),
                'feed_label' => (string) ($feed['label'] ?? ''),
                'publisher' => (string) ($feed['publisher'] ?? ($xml->title ?? '')),
                'location_hint' => (string) ($feed['location_hint'] ?? ''),
            ];
        }

        return $items;
    }

    private function fallbackGuid(string $title, ?string $url, ?string $publishedAt): string
    {
        return mb_substr(hash('sha256', implode('|', [$title, $url, $publishedAt])), 0, 255);
    }

    private function normalizeUrl(string $url): ?string
    {
        $url = trim($url);
        if ($url === '') {
            return null;
        }

        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return $url;
        }

        $query = [];
        if (! empty($parts['query'])) {
            parse_str($parts['query'], $query);
            foreach (array_keys($query) as $key) {
                if (str_starts_with((string) $key, 'utm_')) {
                    unset($query[$key]);
                }
            }
        }

        $normalized = strtolower($parts['scheme']).'://'.strtolower($parts['host']);
        if (! empty($parts['path'])) {
            $normalized .= $parts['path'];
        }
        if ($query !== []) {
            $normalized .= '?'.http_build_query($query);
        }

        return mb_substr($normalized, 0, 2048);
    }

    /**
     * Turn Google News / Google redirect wrappers into the publisher article URL.
     * Falls back to the original feed URL when resolution fails or times out.
     */
    public function resolvePublisherArticleUrl(?string $url, string $descriptionHtml = ''): ?string
    {
        $normalized = $this->normalizeUrl((string) $url);
        if (! $normalized) {
            return null;
        }

        $fromHtml = $this->extractPublisherUrlFromHtml($descriptionHtml);
        if ($fromHtml && ! $this->isGoogleNewsHost($fromHtml)) {
            return $fromHtml;
        }

        if (! $this->isGoogleNewsHost($normalized) && ! $this->isGoogleRedirectHost($normalized)) {
            return $normalized;
        }

        $fromQuery = $this->unwrapGoogleRedirectQuery($normalized);
        if ($fromQuery && ! $this->isGoogleNewsHost($fromQuery) && ! $this->isGoogleRedirectHost($fromQuery)) {
            return $fromQuery;
        }

        $fromLegacy = $this->decodeLegacyGoogleNewsArticleUrl($normalized);
        if ($fromLegacy && ! $this->isGoogleNewsHost($fromLegacy)) {
            return $fromLegacy;
        }

        $fromRpc = $this->resolveGoogleNewsViaBatchexecute($normalized);
        if ($fromRpc && ! $this->isGoogleNewsHost($fromRpc) && ! $this->isGoogleRedirectHost($fromRpc)) {
            return $fromRpc;
        }

        $fromRedirect = $this->followRedirectsForPublisherUrl($normalized);
        if ($fromRedirect && ! $this->isGoogleNewsHost($fromRedirect) && ! $this->isGoogleRedirectHost($fromRedirect)) {
            return $fromRedirect;
        }

        // Keep the feed URL so Learn more still opens something when unwrap fails.
        return $normalized;
    }

    /**
     * Update existing curated RSS rows:
     * - resolve Google News wrappers to publisher URLs
     * - ensure link_url is set for media posts (Learn more)
     * - sync caption/text_content to the richer headline+summary form
     * Does not delete rows or touch unrelated fields.
     *
     * @return array{scanned:int,updated:int,unchanged:int}
     */
    public function backfillPublisherArticleUrls(int $limit = 50): array
    {
        $limit = max(1, min(200, $limit));
        $posts = Post::query()
            ->where('source_type', 'rss')
            ->where('is_curated', true)
            ->where(function ($query) {
                $query->where('source_url', 'like', '%news.google.com%')
                    ->orWhere('link_url', 'like', '%news.google.com%')
                    ->orWhere('source_url', 'like', '%google.com/url%')
                    ->orWhere('link_url', 'like', '%google.com/url%')
                    ->orWhereNull('link_url')
                    ->orWhere('link_url', '')
                    ->orWhereColumn('caption', '!=', 'text_content')
                    ->orWhere(function ($videoQuery) {
                        $videoQuery->where('media_type', 'video')
                            ->where(function ($watch) {
                                $watch->where('media_url', 'like', '%youtube.com%')
                                    ->orWhere('media_url', 'like', '%youtu.be%');
                            });
                    });
            })
            ->orderByDesc('id')
            ->limit($limit)
            ->get();

        $updated = 0;
        $unchanged = 0;
        foreach ($posts as $post) {
            $candidate = (string) ($post->link_url ?: $post->source_url ?: '');
            $resolved = $candidate !== ''
                ? ($this->resolvePublisherArticleUrl($candidate) ?: $this->normalizeUrl($candidate))
                : null;

            $preview = is_array($post->link_preview) ? $post->link_preview : [];
            if ($resolved) {
                $preview['url'] = $resolved;
            }

            $richCaption = $this->richCaptionForExistingPost($post);
            $next = [
                'source_url' => $resolved ?: $post->source_url,
                'link_url' => $resolved ?: ($post->link_url ?: $post->source_url),
                'link_preview' => $preview !== [] ? $preview : $post->link_preview,
            ];
            if ($richCaption !== null) {
                $next['caption'] = $richCaption;
                $next['text_content'] = $richCaption;
            }

            // Demote non-playable "video" rows (YouTube watch links) to image + link_url.
            $mediaUrl = (string) ($post->media_url ?? '');
            if (($post->media_type === 'video' || $this->looksLikeExternalWatchVideoUrl($mediaUrl))
                && ! $this->isDirectPlayableVideoUrl($mediaUrl)) {
                $still = $this->normalizeUrl((string) (
                    $post->thumbnail_url
                        ?: (is_array($post->media_items) ? ($post->media_items[0]['thumbnail_url'] ?? $post->media_items[0]['thumbnailUrl'] ?? null) : null)
                        ?: ''
                ));
                if ($still) {
                    $next['media_url'] = $still;
                    $next['media_type'] = 'image';
                    $next['thumbnail_url'] = $still;
                    $next['media_items'] = [[
                        'url' => $still,
                        'type' => 'image',
                        'posterUrl' => null,
                        'thumbnail_url' => $still,
                        'thumbnailUrl' => $still,
                    ]];
                } else {
                    $next['media_url'] = null;
                    $next['media_type'] = null;
                    $next['media_items'] = null;
                }
                if (empty($next['link_url']) && $mediaUrl !== '') {
                    $next['link_url'] = $this->normalizeUrl($mediaUrl) ?: $mediaUrl;
                }
            }

            $changed = false;
            foreach ($next as $key => $value) {
                $current = $post->getAttribute($key);
                if ($current != $value) {
                    $changed = true;
                    break;
                }
            }

            if (! $changed) {
                $unchanged++;
                continue;
            }

            $post->forceFill($next)->save();
            $updated++;
        }

        return [
            'scanned' => $posts->count(),
            'updated' => $updated,
            'unchanged' => $unchanged,
        ];
    }

    /**
     * Prefer the longer of caption/text_content; if still headline-only, append
     * a cleaned link_preview description when available.
     */
    public function richCaptionForExistingPost(Post $post): ?string
    {
        $caption = trim((string) ($post->caption ?? ''));
        $text = trim((string) ($post->text_content ?? ''));
        $title = $this->stripPublisherFromHeadline((string) ($post->source_title ?? ''));
        $previewDesc = '';
        if (is_array($post->link_preview)) {
            $previewDesc = (string) ($post->link_preview['description'] ?? '');
        }

        $base = mb_strlen($text) >= mb_strlen($caption) ? $text : $caption;
        if ($base === '' && $title !== '') {
            $base = $title;
        }
        if ($base === '') {
            return null;
        }

        $hasBody = str_contains($base, "\n");
        $baseIsTitle = $title !== '' && strcasecmp(
            preg_replace('/\s+/u', ' ', $base) ?: $base,
            preg_replace('/\s+/u', ' ', $title) ?: $title
        ) === 0;

        if (! $hasBody && ($baseIsTitle || $title !== '')) {
            $composed = $this->composeCaption(
                $title !== '' ? $title : $base,
                $previewDesc,
                $previewDesc
            );
            if (mb_strlen($composed) > mb_strlen($base)) {
                return $composed;
            }
        }

        // Sync short caption to richer text_content (or cleaned composed form).
        if ($text !== '' && mb_strlen($text) > mb_strlen($caption)) {
            return $text;
        }

        return $base !== $caption || $base !== $text ? $base : null;
    }

    private function isGoogleNewsHost(string $url): bool
    {
        $host = strtolower((string) (parse_url($url, PHP_URL_HOST) ?: ''));

        return $host === 'news.google.com'
            || str_ends_with($host, '.news.google.com')
            || $host === 'news.google.co.uk'
            || str_contains($host, 'news.google.');
    }

    private function isGoogleRedirectHost(string $url): bool
    {
        $host = strtolower((string) (parse_url($url, PHP_URL_HOST) ?: ''));
        if ($host === '' || (! str_contains($host, 'google.') && ! str_contains($host, 'googleusercontent.'))) {
            return false;
        }

        $path = (string) (parse_url($url, PHP_URL_PATH) ?: '');

        return $host === 'www.google.com'
            || $host === 'google.com'
            || str_starts_with($path, '/url')
            || str_contains($host, 'consent.google.');
    }

    private function extractPublisherUrlFromHtml(string $html): ?string
    {
        $html = trim($html);
        if ($html === '') {
            return null;
        }

        if (! preg_match_all('/href=["\']([^"\']+)["\']/i', $html, $matches)) {
            return null;
        }

        foreach ($matches[1] as $rawHref) {
            $href = html_entity_decode(trim((string) $rawHref), ENT_QUOTES | ENT_HTML5);
            $normalized = $this->normalizeUrl($href);
            if (! $normalized) {
                continue;
            }
            if ($this->isGoogleNewsHost($normalized) || $this->isGoogleRedirectHost($normalized)) {
                $unwrapped = $this->unwrapGoogleRedirectQuery($normalized);
                if ($unwrapped && ! $this->isGoogleNewsHost($unwrapped) && ! $this->isGoogleRedirectHost($unwrapped)) {
                    return $unwrapped;
                }
                continue;
            }

            return $normalized;
        }

        return null;
    }

    private function unwrapGoogleRedirectQuery(string $url): ?string
    {
        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['query'])) {
            return null;
        }

        parse_str((string) $parts['query'], $query);
        foreach (['url', 'q', 'continue'] as $key) {
            $candidate = isset($query[$key]) ? trim((string) $query[$key]) : '';
            if ($candidate === '') {
                continue;
            }
            $normalized = $this->normalizeUrl($candidate);
            if ($normalized && ! $this->isGoogleNewsHost($normalized) && ! $this->isGoogleRedirectHost($normalized)) {
                return $normalized;
            }
        }

        return null;
    }

    /**
     * Legacy CBMi tokens sometimes embed a plaintext http(s) URL inside base64.
     */
    private function decodeLegacyGoogleNewsArticleUrl(string $url): ?string
    {
        $articleId = $this->googleNewsArticleId($url);
        if ($articleId === null || $articleId === '') {
            return null;
        }

        $padded = strtr($articleId, '-_', '+/');
        $pad = strlen($padded) % 4;
        if ($pad > 0) {
            $padded .= str_repeat('=', 4 - $pad);
        }
        $decoded = base64_decode($padded, true);
        if (! is_string($decoded) || $decoded === '') {
            return null;
        }

        if (preg_match('#https?://[^\x00-\x1f"\'<>\s]+#', $decoded, $match)) {
            $normalized = $this->normalizeUrl(rtrim($match[0], ".,);]"));
            if ($normalized && ! $this->isGoogleNewsHost($normalized)) {
                return $normalized;
            }
        }

        return null;
    }

    private function googleNewsArticleId(string $url): ?string
    {
        $path = (string) (parse_url($url, PHP_URL_PATH) ?: '');
        if (! preg_match('~/(?:rss/)?articles/([^/?#]+)~', $path, $match)
            && ! preg_match('~/read/([^/?#]+)~', $path, $match)) {
            return null;
        }

        return rawurldecode($match[1]);
    }

    private function resolveHttpTimeoutSeconds(): int
    {
        return max(3, min(20, (int) config('gazetteer_news.http.timeout_seconds', 12)));
    }

    private function googleNewsHttpHeaders(): array
    {
        return [
            // Browser UA + consent cookies avoid the EU "Before you continue" interstitial.
            'User-Agent' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Cookie' => 'CONSENT=YES+cb; SOCS=CAI',
            'Accept-Language' => 'en-US,en;q=0.9',
        ];
    }

    private function googleNewsSplashUrl(string $articleId): string
    {
        // Force a US edition + ucbcb=1 so EU consent redirects do not swallow signatures.
        return 'https://news.google.com/rss/articles/'.$articleId
            .'?hl=en-US&gl=US&ceid=US:en&ucbcb=1';
    }

    private function resolveGoogleNewsViaBatchexecute(string $url): ?string
    {
        $articleId = $this->googleNewsArticleId($url);
        if ($articleId === null || $articleId === '') {
            return null;
        }

        $timeout = $this->resolveHttpTimeoutSeconds();
        $headers = $this->googleNewsHttpHeaders();

        try {
            $splash = Http::timeout($timeout)
                ->withOptions(['allow_redirects' => true])
                ->withHeaders($headers)
                ->get($this->googleNewsSplashUrl($articleId));
        } catch (\Throwable) {
            return null;
        }

        if (! $splash->successful()) {
            return null;
        }

        $effective = $this->normalizeUrl((string) $splash->effectiveUri());
        if ($effective && ! $this->isGoogleNewsHost($effective) && ! $this->isGoogleRedirectHost($effective)) {
            return $effective;
        }

        $html = (string) $splash->body();
        if (! preg_match('/data-n-a-sg="([^"]+)"/', $html, $sgMatch)
            || ! preg_match('/data-n-a-ts="([^"]+)"/', $html, $tsMatch)) {
            return null;
        }

        $signature = $sgMatch[1];
        $timestamp = $tsMatch[1];
        $inner = '["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,'
            .'null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],'
            .'"'.$articleId.'",'.$timestamp.',"'.$signature.'"]';
        $payload = [
            'f.req' => json_encode([[['Fbv4je', $inner, null, 'generic']]], JSON_UNESCAPED_SLASHES),
        ];

        try {
            $rpc = Http::asForm()
                ->timeout($timeout)
                ->withHeaders(array_merge($headers, [
                    'Content-Type' => 'application/x-www-form-urlencoded;charset=UTF-8',
                ]))
                ->post('https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je', $payload);
        } catch (\Throwable) {
            return null;
        }

        if (! $rpc->successful()) {
            return null;
        }

        $body = (string) $rpc->body();
        // batchexecute responses are often prefixed with )]}'\n
        $jsonStart = strpos($body, '[');
        if ($jsonStart === false) {
            return null;
        }
        $decoded = json_decode(substr($body, $jsonStart), true);
        if (! is_array($decoded) || ! isset($decoded[0][2]) || ! is_string($decoded[0][2])) {
            return null;
        }

        $innerDecoded = json_decode($decoded[0][2], true);
        if (! is_array($innerDecoded)) {
            return null;
        }

        $candidate = null;
        if (isset($innerDecoded[1]) && is_string($innerDecoded[1])) {
            $candidate = $innerDecoded[1];
        } else {
            array_walk_recursive($innerDecoded, function ($value) use (&$candidate) {
                if ($candidate !== null || ! is_string($value)) {
                    return;
                }
                if (str_starts_with($value, 'http://') || str_starts_with($value, 'https://')) {
                    $candidate = $value;
                }
            });
        }

        $normalized = $this->normalizeUrl((string) $candidate);

        return $normalized ?: null;
    }

    private function followRedirectsForPublisherUrl(string $url): ?string
    {
        try {
            $response = Http::timeout($this->resolveHttpTimeoutSeconds())
                ->withOptions([
                    'allow_redirects' => [
                        'max' => 8,
                        'track_redirects' => true,
                    ],
                ])
                ->withHeaders($this->googleNewsHttpHeaders())
                ->get($url);
        } catch (\Throwable) {
            return null;
        }

        $effective = $this->normalizeUrl((string) ($response->effectiveUri() ?: ''));
        if ($effective && ! $this->isGoogleNewsHost($effective) && ! $this->isGoogleRedirectHost($effective)) {
            return $effective;
        }

        $history = $response->header('X-Guzzle-Redirect-History');
        if (is_string($history) && $history !== '') {
            foreach (array_reverse(array_map('trim', explode(',', $history))) as $hop) {
                $normalized = $this->normalizeUrl($hop);
                if ($normalized && ! $this->isGoogleNewsHost($normalized) && ! $this->isGoogleRedirectHost($normalized)) {
                    return $normalized;
                }
            }
        }

        return null;
    }

    private function alreadyImported(array $dedupe): bool
    {
        return Post::withTrashed()
            ->where(function ($query) use ($dedupe) {
                if (! empty($dedupe['guid'])) {
                    $query->orWhere('source_guid', $dedupe['guid']);
                }
                if (! empty($dedupe['url'])) {
                    $query->orWhere('source_url', $dedupe['url']);
                }
            })
            ->exists();
    }

    /**
     * @param  array<string,mixed>  $feedItem
     * @return array{guid:?string,url:?string}
     */
    private function dedupeKeys(array $feedItem): array
    {
        $url = isset($feedItem['url']) ? (string) $feedItem['url'] : null;
        $canonical = $url ? $this->canonicalUrlForDedupe($url) : null;

        return [
            'guid' => isset($feedItem['guid']) ? (string) $feedItem['guid'] : null,
            'url' => $canonical ?: $url,
        ];
    }

    /**
     * Cheap rejects before Gemini — empty / truncated / ad-only rows.
     *
     * @param  array<string,mixed>  $feedItem
     */
    private function cheapSkipReasonBeforeLlm(array $feedItem): ?string
    {
        $title = $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? ''));
        $titleNorm = $this->normalizeTitleFingerprint($title);
        if ($titleNorm === '' || mb_strlen($titleNorm) < 12) {
            return 'empty_or_truncated_title';
        }

        $body = trim((string) ($feedItem['description'] ?? '').' '.(string) ($feedItem['content_encoded'] ?? ''));
        $body = preg_replace('/\s+/u', ' ', $body) ?? $body;
        $combinedLen = mb_strlen($titleNorm) + mb_strlen($body);
        if ($combinedLen < 28) {
            return 'empty_or_truncated_text';
        }

        $lowerTitle = mb_strtolower($titleNorm);
        foreach (['advertisement', 'sponsored content', 'newsletter signup'] as $blocked) {
            if ($lowerTitle === $blocked || str_starts_with($lowerTitle, $blocked.' ')) {
                return 'non_news_title';
            }
        }

        return null;
    }

    /**
     * Title + canonical URL + short body hash — catches cross-feed duplicates
     * that share neither GUID nor exact source_url.
     *
     * @param  array<string,mixed>  $feedItem
     * @param  array<string, true>  $seenFingerprints
     */
    private function alreadySeenContent(array $feedItem, array &$seenFingerprints): bool
    {
        $fingerprint = $this->contentFingerprint($feedItem);
        if ($fingerprint !== '' && isset($seenFingerprints[$fingerprint])) {
            return true;
        }

        $titleNorm = $this->normalizeTitleFingerprint(
            $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? ''))
        );
        $canonicalUrl = $this->canonicalUrlForDedupe((string) ($feedItem['url'] ?? ''));

        $exists = Post::withTrashed()
            ->where('source_type', 'rss')
            ->where(function ($query) use ($fingerprint, $titleNorm, $canonicalUrl) {
                if ($fingerprint !== '') {
                    $query->orWhere('source_metadata->content_fingerprint', $fingerprint);
                }
                if ($canonicalUrl !== null && $canonicalUrl !== '') {
                    $query->orWhere('source_url', $canonicalUrl);
                }
                if ($titleNorm !== '' && mb_strlen($titleNorm) >= 16) {
                    $query->orWhereRaw('lower(trim(source_title)) = ?', [$titleNorm]);
                }
            })
            ->exists();

        if ($fingerprint !== '') {
            $seenFingerprints[$fingerprint] = true;
        }

        return $exists;
    }

    /**
     * @param  array<string,mixed>  $feedItem
     */
    private function contentFingerprint(array $feedItem): string
    {
        $title = $this->normalizeTitleFingerprint(
            $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? ''))
        );
        $url = $this->canonicalUrlForDedupe((string) ($feedItem['url'] ?? '')) ?: '';
        $body = mb_strtolower(trim((string) ($feedItem['description'] ?? '')));
        $body = preg_replace('/\s+/u', ' ', $body) ?? $body;
        $body = mb_substr($body, 0, 280);
        if ($title === '' && $url === '' && $body === '') {
            return '';
        }

        return hash('sha256', $title.'|'.$url.'|'.$body);
    }

    private function normalizeTitleFingerprint(string $title): string
    {
        $lower = mb_strtolower(trim($title));
        if ($lower === '') {
            return '';
        }
        $stripped = preg_replace('/[^\p{L}\p{N}\s]+/u', ' ', $lower) ?? $lower;
        $collapsed = preg_replace('/\s+/u', ' ', $stripped) ?? $stripped;

        return trim($collapsed);
    }

    private function canonicalUrlForDedupe(string $url): ?string
    {
        $normalized = $this->normalizeUrl($url);
        if ($normalized === null || $normalized === '') {
            return null;
        }

        $parts = parse_url($normalized);
        if (! is_array($parts) || empty($parts['host'])) {
            return $normalized;
        }

        $scheme = strtolower((string) ($parts['scheme'] ?? 'https'));
        $host = strtolower((string) $parts['host']);
        $path = (string) ($parts['path'] ?? '/');
        // Drop tracking query/fragment — same article, different utm_* still dedupes.
        return $scheme.'://'.$host.($path === '' ? '/' : $path);
    }

    /**
     * @param  array<string,mixed>  $feedItem
     * @param  array<string,mixed>  $feed
     * @return array<string,mixed>|null
     */
    private function classifyStory(array $feedItem, array $feed): ?array
    {
        $locationHint = trim((string) ($feed['location_hint'] ?? ''));
        $publisher = trim((string) ($feedItem['publisher'] ?? $feed['publisher'] ?? ''));
        $description = trim((string) ($feedItem['description'] ?? ''));
        $contentEncoded = trim((string) ($feedItem['content_encoded'] ?? ''));
        // Pass the full RSS body text to Gemini (bounded for request size).
        $sourceBody = trim($description.($contentEncoded !== '' ? "\n\n".$contentEncoded : ''));
        $sourceBody = mb_substr($sourceBody, 0, 6000);
        $fallback = $this->fallbackClassification($feedItem, $feed, $publisher, $locationHint);

        $key = trim((string) config('gazetteer_news.llm.key'));
        $url = trim((string) config('gazetteer_news.llm.url'));
        $model = trim((string) config('gazetteer_news.llm.model'));
        if ($key === '' || $url === '' || $model === '') {
            return $fallback;
        }

        try {
            $response = Http::timeout((int) config('gazetteer_news.llm.timeout_seconds', 20))
                ->withToken($key)
                ->acceptJson()
                ->post($url, [
                    'model' => $model,
                    'response_format' => ['type' => 'json_object'],
                    'messages' => [
                        [
                            'role' => 'system',
                            'content' => 'You classify RSS news for a location-based social feed. Return compact JSON with keys: summary, location_label, location_local, location_regional, location_national, country_iso2, latitude, longitude, confidence, publisher. Location fields must describe where the story events actually take place, not where the RSS feed was fetched from. Example: a Los Angeles earthquake found in a Japan Google News feed must be tagged Los Angeles / California / United States / US, never Japan. Set confidence to high, medium, or low based on how clearly the article identifies that event place. Use low when the place is unclear or only inferred from the feed. country_iso2 must be the ISO-3166 alpha-2 code for the event country when known. Write an original detailed summary of 2-3 sentences (about 45-70 words) covering the key facts and local impact. Never copy paywalled article text verbatim and never paste the full RSS description. Prefer null for unknown coordinates.',
                        ],
                        [
                            'role' => 'user',
                            'content' => json_encode([
                                'title' => $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? '')),
                                'publisher' => $publisher !== '' ? $publisher : null,
                                'feed_label' => $feed['label'] ?? null,
                                'feed_location_hint' => $locationHint !== '' ? $locationHint : null,
                                'location_rule' => 'Extract the real-world event location only. Never copy the requested feed country when the story is foreign news.',
                                'link' => $feedItem['url'] ?? null,
                                'description' => $description !== '' ? mb_substr($description, 0, 3000) : null,
                                'content_encoded' => $contentEncoded !== '' ? mb_substr($contentEncoded, 0, 3000) : null,
                                'source_body' => $sourceBody !== '' ? $sourceBody : null,
                            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                        ],
                    ],
                ]);
        } catch (\Throwable) {
            return $fallback;
        }

        if (! $response->ok()) {
            return $fallback;
        }

        $content = $response->json('choices.0.message.content');
        if (! is_string($content) || trim($content) === '') {
            return $fallback;
        }

        $decoded = json_decode(trim($content), true);
        if (! is_array($decoded)) {
            return $fallback;
        }

        $summary = trim((string) ($decoded['summary'] ?? ''));
        $label = trim((string) ($decoded['location_label'] ?? ''));
        if ($summary === '' || $label === '') {
            return $fallback;
        }

        $confidence = strtolower(trim((string) ($decoded['confidence'] ?? 'low')));
        if (! in_array($confidence, ['high', 'medium', 'low'], true)) {
            $confidence = 'low';
        }

        $iso2 = strtoupper(trim((string) ($decoded['country_iso2'] ?? '')));
        if ($iso2 !== '' && ! preg_match('/^[A-Z]{2}$/', $iso2)) {
            $iso2 = '';
        }
        if ($iso2 === '') {
            $iso2 = (string) ($this->inferCountryIso2(
                $this->nullableString($decoded['location_national'] ?? null) ?? $label
            ) ?? '');
        }

        $normalized = LocationHierarchy::normalizeLocation(
            $this->nullableString($decoded['location_local'] ?? null),
            $this->nullableString($decoded['location_regional'] ?? null),
            $this->nullableString($decoded['location_national'] ?? null),
            $iso2 !== '' ? $iso2 : null
        );

        return [
            'summary' => mb_substr($summary, 0, 1200),
            'location_label' => $label,
            'location_local' => $normalized['local'],
            'location_regional' => $normalized['regional'],
            'location_national' => $normalized['national'],
            'country_iso2' => $normalized['iso2'],
            'latitude' => is_numeric($decoded['latitude'] ?? null) ? (float) $decoded['latitude'] : null,
            'longitude' => is_numeric($decoded['longitude'] ?? null) ? (float) $decoded['longitude'] : null,
            'confidence' => $confidence,
            'publisher' => $this->nullableString($decoded['publisher'] ?? $publisher),
        ];
    }

    /**
     * Keep media-rich RSS items importable when the LLM blanks a story.
     *
     * @param  array<string,mixed>  $feedItem
     * @param  array<string,mixed>  $feed
     * @return array<string,mixed>
     */
    private function fallbackClassification(array $feedItem, array $feed, string $publisher, string $locationHint): array
    {
        $title = trim((string) ($feedItem['title'] ?? 'Curated update'));
        $label = $locationHint !== '' ? $locationHint : 'World';
        $body = $this->cleanTextExcerpt(
            (string) ($feedItem['description'] ?? $feedItem['content_encoded'] ?? ''),
            320
        );
        $summary = $body !== ''
            ? $body
            : ('Curated from '.$publisher.': '.$title.'.');

        return [
            'summary' => mb_substr($summary, 0, 1200),
            'location_label' => $label,
            'location_local' => null,
            'location_regional' => null,
            'location_national' => in_array(strtolower($label), ['ireland', 'world', 'europe', 'japan', 'united states'], true)
                ? ($label === 'World' ? null : $label)
                : $label,
            'country_iso2' => $this->inferCountryIso2($label),
            'latitude' => null,
            'longitude' => null,
            // Feed-parameter fallback is intentionally low confidence and will be skipped.
            'confidence' => 'low',
            'publisher' => $publisher !== '' ? $publisher : null,
        ];
    }

    /**
     * Keep only stories whose extracted event location matches the requested target.
     * Country targets accept contained regions/cities; region targets accept child cities.
     *
     * @param  array<string,mixed>  $classified
     * @param  array<string,mixed>  $feed
     */
    private function matchesTargetLocation(array $classified, array $feed): bool
    {
        $targetPlace = trim((string) ($feed['target_place'] ?? $feed['location_hint'] ?? ''));
        $targetIso = strtoupper(trim((string) ($feed['country_iso'] ?? '')));
        if ($targetPlace === '' && $targetIso === '') {
            return true;
        }

        if ($targetPlace !== '' && \App\Support\LocationHierarchy::isRegion($targetPlace)) {
            return $this->classifiedMatchesRegion($classified, $targetPlace);
        }

        if ($targetPlace !== '' && \App\Support\LocationHierarchy::isCountry($targetPlace)) {
            return $this->matchesTargetCountry($classified, $feed);
        }

        if ($targetPlace === '' && $targetIso !== '') {
            return $this->matchesTargetCountry($classified, $feed);
        }

        return $this->classifiedMatchesPlace($classified, $targetPlace);
    }

    /**
     * When ingesting for a target country (e.g. Japan), keep only stories whose
     * extracted event country matches that target.
     *
     * @param  array<string,mixed>  $classified
     * @param  array<string,mixed>  $feed
     */
    private function matchesTargetCountry(array $classified, array $feed): bool
    {
        $targetIso = strtoupper(trim((string) ($feed['country_iso'] ?? '')));
        $targetName = strtolower(trim((string) ($feed['location_hint'] ?? $feed['target_place'] ?? '')));
        if ($targetIso === '' && $targetName === '') {
            return true;
        }

        $extractedIso = strtoupper(trim((string) ($classified['country_iso2'] ?? '')));
        if ($targetIso !== '' && $extractedIso !== '' && $extractedIso === $targetIso) {
            return true;
        }

        $haystacks = [
            strtolower(trim((string) ($classified['location_national'] ?? ''))),
            strtolower(trim((string) ($classified['location_regional'] ?? ''))),
            strtolower(trim((string) ($classified['location_local'] ?? ''))),
            strtolower(trim((string) ($classified['location_label'] ?? ''))),
        ];

        $needles = \App\Support\LocationHierarchy::needlesForLocationFilter(
            $targetName !== '' ? $targetName : $targetIso
        );
        foreach ($needles as $needle) {
            $needle = strtolower(trim((string) $needle));
            if ($needle === '' || mb_strlen($needle) <= 2) {
                continue;
            }
            foreach ($haystacks as $haystack) {
                if ($haystack !== '' && ($haystack === $needle || str_contains($haystack, $needle))) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * @param  array<string,mixed>  $classified
     */
    private function classifiedMatchesRegion(array $classified, string $region): bool
    {
        $needles = array_map(
            static fn ($value) => strtolower(trim((string) $value)),
            \App\Support\LocationHierarchy::needlesForLocationFilter($region)
        );
        $haystacks = [
            strtolower(trim((string) ($classified['location_regional'] ?? ''))),
            strtolower(trim((string) ($classified['location_local'] ?? ''))),
            strtolower(trim((string) ($classified['location_label'] ?? ''))),
            strtolower(trim((string) ($classified['location_national'] ?? ''))),
        ];

        foreach ($needles as $needle) {
            if ($needle === '') {
                continue;
            }
            foreach ($haystacks as $haystack) {
                if ($haystack !== '' && ($haystack === $needle || str_contains($haystack, $needle))) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * @param  array<string,mixed>  $classified
     */
    private function classifiedMatchesPlace(array $classified, string $place): bool
    {
        $needle = strtolower(trim($place));
        if ($needle === '') {
            return true;
        }
        foreach ([
            (string) ($classified['location_local'] ?? ''),
            (string) ($classified['location_regional'] ?? ''),
            (string) ($classified['location_label'] ?? ''),
            (string) ($classified['location_national'] ?? ''),
        ] as $haystack) {
            $haystack = strtolower(trim($haystack));
            if ($haystack !== '' && ($haystack === $needle || str_contains($haystack, $needle) || str_contains($needle, $haystack))) {
                return true;
            }
        }

        return false;
    }

    private function inferCountryIso2(?string $countryName): ?string
    {
        $name = trim((string) $countryName);
        if ($name === '') {
            return null;
        }

        $normalized = LocationHierarchy::normalizeLocation(null, null, $name, null);

        return $normalized['iso2'] ?? null;
    }

    /**
     * Strip HTML and collapse whitespace for captions / excerpts shown in the feed.
     */
    public function cleanTextExcerpt(?string $raw, int $maxChars = 700): string
    {
        $text = html_entity_decode(strip_tags((string) $raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace('/\s+/u', ' ', $text) ?? '';
        $text = trim($text);
        if ($text === '') {
            return '';
        }
        if (mb_strlen($text) <= $maxChars) {
            return $text;
        }

        $cut = mb_substr($text, 0, $maxChars);
        if (preg_match('/^(.*)\b\W*$/u', $cut, $match) && trim((string) $match[1]) !== '') {
            $cut = trim((string) $match[1]);
        }

        return rtrim($cut, " \t.,;:").'…';
    }

    /**
     * Media posts should read like mini-articles: headline, blank line, then summary.
     * Falls back to a cleaned RSS description excerpt when the LLM summary is empty.
     */
    private function composeCaption(string $title, string $summary, string $descriptionFallback = ''): string
    {
        $title = $this->stripPublisherFromHeadline($title);
        $summary = $this->cleanTextExcerpt($summary, 700);
        if ($summary === '') {
            $summary = $this->cleanTextExcerpt($descriptionFallback, 700);
        }
        if ($title === '') {
            return $summary;
        }
        if ($summary === '' || strcasecmp($title, $summary) === 0) {
            return $title;
        }
        // Avoid "Title\n\nTitle. more words" when the excerpt starts with the headline.
        if (str_starts_with(mb_strtolower($summary), mb_strtolower($title))) {
            $remainder = trim(mb_substr($summary, mb_strlen($title)));
            $remainder = ltrim($remainder, " \t-–—:.,");
            if ($remainder !== '') {
                return $title."\n\n".$remainder;
            }

            return $title;
        }

        return $title."\n\n".$summary;
    }

    /**
     * Google News titles often append " - Outlet Name"; source attribution already lives
     * on source_publisher / the curated badge, so strip that trailing publisher clause.
     */
    private function stripPublisherFromHeadline(string $title): string
    {
        $title = trim(html_entity_decode($title, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($title === '') {
            return '';
        }

        // "Headline - ABC7 Los Angeles" / "Headline — The Irish Times"
        $stripped = preg_replace(
            '/\s+[\-\x{2013}\x{2014}|]\s+[A-Z0-9][\w.&\'’ ]{1,80}$/u',
            '',
            $title
        );

        $stripped = is_string($stripped) ? trim($stripped) : $title;

        return $stripped !== '' ? $stripped : $title;
    }

    private function nullableString(mixed $value): ?string
    {
        $string = trim((string) $value);

        return $string !== '' ? $string : null;
    }

    /**
     * @param  array<string,mixed>  $classified
     * @param  array<string,mixed>  $feedItem
     * @param  array<string,mixed>  $feed
     * @return array<string,mixed>
     */
    private function buildPostPayload(array $classified, array $feedItem, array $feed): array
    {
        // Always geo-tag from the story's event location (Gemini + geocoder), never from
        // the RSS feed country. A LA quake in gl=JP must land in United States, not Japan.
        $resolveQuery = $classified['location_label']
            ?? $classified['location_local']
            ?? $classified['location_regional']
            ?? $classified['location_national']
            ?? null;

        $resolved = app(GoogleMapsLocationService::class)->resolve(null, $resolveQuery);

        // Prefer Gemini's event hierarchy; geocoder only fills gaps / place_id.
        $locationLabel = $classified['location_label'] ?? $resolved['label'] ?? null;
        $normalized = LocationHierarchy::normalizeLocation(
            $classified['location_local'] ?? $resolved['local'] ?? null,
            $classified['location_regional'] ?? $resolved['regional'] ?? null,
            $classified['location_national'] ?? $resolved['national'] ?? null,
            $classified['country_iso2'] ?? null
        );
        $locationLocal = $normalized['local'];
        $locationRegional = $normalized['regional'];
        $locationNational = $normalized['national'];
        $locationIso2 = $normalized['iso2'];
        // If Gemini/geocoder left regional as the city itself, lift to the parent region
        // so California feeds include Los Angeles posts via regional matching too.
        $parentRegion = LocationHierarchy::regionForCity((string) ($locationLocal ?: $locationRegional ?: ''));
        if ($parentRegion && (! $locationRegional || strcasecmp((string) $locationRegional, (string) $locationLocal) === 0)) {
            $locationRegional = LocationHierarchy::canonicalizeRegionDisplay($parentRegion, $locationIso2)
                ?? ucwords($parentRegion);
        }
        if (! $locationNational) {
            $parentCountry = LocationHierarchy::countryForCity((string) ($locationLocal ?: $locationRegional ?: ''));
            if ($parentCountry) {
                $lifted = LocationHierarchy::normalizeLocation($locationLocal, $locationRegional, $parentCountry, $locationIso2);
                $locationNational = $lifted['national'];
                $locationIso2 = $lifted['iso2'] ?? $locationIso2;
                $locationRegional = $lifted['regional'] ?? $locationRegional;
            }
        }
        $latitude = $classified['latitude'] ?? $resolved['latitude'] ?? null;
        $longitude = $classified['longitude'] ?? $resolved['longitude'] ?? null;
        $placeId = $resolved['place_id'] ?? null;
        $feedUrl = $this->normalizeUrl((string) ($feedItem['url'] ?? ''));
        // Google News RSS wraps publishers; resolve to the article URL when possible.
        $sourceUrl = $this->resolvePublisherArticleUrl(
            $feedUrl,
            (string) ($feedItem['description_html'] ?? $feedItem['content_html'] ?? '')
        ) ?: $feedUrl;
        $mediaUrl = $this->normalizeUrl((string) ($feedItem['media_url'] ?? ''));
        $mediaType = $this->normalizeMediaType($feedItem['media_type'] ?? null, $mediaUrl);
        $imageUrl = $this->normalizeUrl((string) ($feedItem['image_url'] ?? ''));
        $thumbnail = $this->normalizeUrl((string) (
            $feedItem['thumbnail_url']
                ?? $imageUrl
                ?? ($mediaType === 'image' ? $mediaUrl : '')
        ));
        // Never promote YouTube / watch-page URLs to video cards — only genuine file URLs.
        if ($mediaType === 'video' && ! $this->isDirectPlayableVideoUrl($mediaUrl)) {
            $mediaType = null;
            $mediaUrl = null;
        }
        // Still-image cards: promote image_url when there is no playable .mp4.
        if ((! $mediaUrl || $mediaType !== 'video') && $imageUrl) {
            if (! $mediaUrl || $mediaType !== 'image') {
                $mediaUrl = $imageUrl;
                $mediaType = 'image';
            }
            $thumbnail = $thumbnail ?: $imageUrl;
        }
        if ($mediaType === 'image' && ! $mediaUrl && $thumbnail) {
            $mediaUrl = $thumbnail;
        }
        if ((! $mediaUrl || $mediaType !== 'video') && ! $imageUrl && $thumbnail) {
            $mediaUrl = $thumbnail;
            $mediaType = 'image';
            $imageUrl = $thumbnail;
        }
        if ($mediaType === 'video') {
            $thumbnail = $thumbnail ?: ($imageUrl ?: null);
        }
        $publisher = $classified['publisher'] ?? $feedItem['publisher'] ?? $feed['publisher'] ?? null;
        $publishedAt = isset($feedItem['published_at']) ? Carbon::parse((string) $feedItem['published_at']) : null;
        $mediaItems = null;
        if ($mediaUrl && $mediaType) {
            $mediaItems = [[
                'url' => $mediaUrl,
                'type' => $mediaType,
                'posterUrl' => $mediaType === 'video' ? $thumbnail : null,
                'thumbnail_url' => $thumbnail ?: $imageUrl,
                'thumbnailUrl' => $thumbnail ?: $imageUrl,
            ]];
        }
        $title = $this->stripPublisherFromHeadline((string) ($feedItem['title'] ?? ''));
        $summary = trim((string) ($classified['summary'] ?? ''));
        $descriptionFallback = (string) (
            $feedItem['description']
                ?? $feedItem['content_encoded']
                ?? $feedItem['description_html']
                ?? $feedItem['content_html']
                ?? ''
        );
        $caption = $this->composeCaption($title, $summary, $descriptionFallback);
        $isTextOnly = (! $mediaUrl || ! in_array($mediaType, ['image', 'video'], true))
            && trim($caption) !== '';
        $cardStyle = $isTextOnly
            ? $this->pickTextCardStyle((string) ($feedItem['guid'] ?? $title.$sourceUrl))
            : null;

        return [
            'user_id' => null,
            'user_handle' => (string) (config('gazetteer_news.curator.handle') ?? 'GazetteerDigest'),
            'text_content' => $caption,
            'caption' => $caption,
            'media_url' => $mediaUrl ?: null,
            'media_type' => $mediaType,
            'thumbnail_url' => $thumbnail ?: ($imageUrl ?: null),
            'media_items' => $mediaItems,
            'card_style' => $cardStyle,
            'location_label' => $locationLabel,
            'location_local' => $locationLocal,
            'location_regional' => $locationRegional,
            'location_national' => $locationNational,
            'location_iso2' => $locationIso2,
            'place_id' => $placeId,
            'latitude' => is_numeric($latitude) ? (float) $latitude : null,
            'longitude' => is_numeric($longitude) ? (float) $longitude : null,
            'source_guid' => (string) ($feedItem['guid'] ?? ''),
            'source_url' => $sourceUrl,
            // All RSS cards (text + image/video) expose Learn more via link_url.
            'link_url' => $sourceUrl !== '' && $sourceUrl !== null ? $sourceUrl : null,
            'source_type' => 'rss',
            'is_curated' => true,
            'source_title' => mb_substr($title, 0, 500),
            'source_publisher' => $publisher ? mb_substr((string) $publisher, 0, 255) : null,
            'source_published_at' => $publishedAt,
            'source_metadata' => [
                'feed_key' => $feed['key'] ?? null,
                'feed_label' => $feed['label'] ?? null,
                'location_hint' => $feed['location_hint'] ?? null,
                'original_guid' => $feedItem['guid'] ?? null,
                'rss_media_type' => $mediaType,
                'event_country_iso2' => $locationIso2 ?? ($classified['country_iso2'] ?? null),
                'geo_confidence' => $classified['confidence'] ?? null,
                'content_fingerprint' => $this->contentFingerprint($feedItem) ?: null,
            ],
            'link_preview' => $sourceUrl
                ? [
                    'url' => $sourceUrl,
                    'title' => $title !== '' ? $title : ($feedItem['title'] ?? null),
                    'description' => $classified['summary'],
                    'image_url' => $thumbnail ?: ($mediaType === 'image' ? $mediaUrl : null),
                    'source' => $publisher,
                ]
                : null,
            'status' => 'published',
        ];
    }

    private function curatorUser(): User
    {
        $curator = config('gazetteer_news.curator', []);
        $handle = (string) ($curator['handle'] ?? 'GazetteerDigest');

        return User::firstOrCreate(
            ['handle' => $handle],
            [
                'username' => $handle,
                'email' => (string) ($curator['email'] ?? 'gazetteer-digest@gazetteer.app'),
                'password' => Str::random(40),
                'display_name' => (string) ($curator['display_name'] ?? 'Gazetteer Digest'),
                'bio' => (string) ($curator['bio'] ?? 'Curated headlines summarized for Gazetteer.'),
                'account_type' => 'personal',
                'is_verified' => true,
            ]
        );
    }

    private function parseDate(string $value): ?string
    {
        $value = trim($value);
        if ($value === '') {
            return null;
        }

        try {
            return Carbon::parse($value)->toISOString();
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Pull enclosure / media:thumbnail / media:content / HTML <img> & .mp4 into post media fields.
     * Always keeps image_url when a still is found — even if the primary card is a video.
     *
     * @return array{media_url:?string, media_type:?string, thumbnail_url:?string, image_url:?string}
     */
    private function extractRssMedia(\SimpleXMLElement $node): array
    {
        $videoUrl = null;
        $imageUrl = null;
        $thumbnailUrl = null;

        foreach ($node->enclosure ?? [] as $enclosure) {
            $url = trim((string) ($enclosure['url'] ?? ''));
            if ($url === '') {
                continue;
            }
            $type = $this->guessMediaType($url, (string) ($enclosure['type'] ?? ''));
            if ($type === 'video' && ! $videoUrl) {
                $videoUrl = $url;
            } elseif ($type === 'image' && ! $imageUrl) {
                $imageUrl = $url;
            }
        }

        $media = $node->children('media', true);
        if ($media) {
            $this->absorbMediaRssNodes($media, $videoUrl, $imageUrl, $thumbnailUrl);
            // ABC News etc. nest stills under media:group rather than top-level media:content.
            foreach ($media->group ?? [] as $group) {
                $this->absorbMediaRssNodes($group, $videoUrl, $imageUrl, $thumbnailUrl);
            }
            if (! $imageUrl && $thumbnailUrl) {
                $imageUrl = $thumbnailUrl;
            }
        }

        $html = (string) ($node->description ?? '');
        $contentNs = $node->children('content', true);
        if (isset($contentNs->encoded)) {
            $html .= ' '.(string) $contentNs->encoded;
        }
        $this->mergeMediaFromHtml($html, $videoUrl, $imageUrl, $thumbnailUrl);

        return $this->finalizeExtractedMedia($videoUrl, $imageUrl, $thumbnailUrl);
    }

    /**
     * @param  array<string,string>  $namespaces
     * @return array{media_url:?string, media_type:?string, thumbnail_url:?string, image_url:?string}
     */
    private function extractAtomMedia(\SimpleXMLElement $entry, array $namespaces, string $html = ''): array
    {
        $videoUrl = null;
        $imageUrl = null;
        $thumbnailUrl = null;

        if (isset($namespaces['media'])) {
            $media = $entry->children($namespaces['media']);
            foreach ($media->thumbnail ?? [] as $thumb) {
                $url = trim((string) ($thumb->attributes()->url ?? ''));
                if ($url !== '' && ! $thumbnailUrl) {
                    $thumbnailUrl = $url;
                }
            }
            foreach ($media->content ?? [] as $content) {
                $url = trim((string) ($content->attributes()->url ?? ''));
                if ($url === '') {
                    continue;
                }
                $type = $this->guessMediaType(
                    $url,
                    (string) ($content->attributes()->type ?? ''),
                    (string) ($content->attributes()->medium ?? '')
                );
                if ($type === 'video' && ! $videoUrl) {
                    $videoUrl = $url;
                } elseif ($type === 'image') {
                    $imageUrl = $imageUrl ?: $url;
                    $thumbnailUrl = $thumbnailUrl ?: $url;
                }
            }
            if (isset($media->group)) {
                foreach ($media->group->thumbnail ?? [] as $thumb) {
                    $url = trim((string) ($thumb->attributes()->url ?? ''));
                    if ($url !== '' && ! $thumbnailUrl) {
                        $thumbnailUrl = $url;
                    }
                }
                foreach ($media->group->content ?? [] as $content) {
                    $url = trim((string) ($content->attributes()->url ?? ''));
                    if ($url === '') {
                        continue;
                    }
                    $type = $this->guessMediaType(
                        $url,
                        (string) ($content->attributes()->type ?? ''),
                        (string) ($content->attributes()->medium ?? '')
                    );
                    if ($type === 'video' && ! $videoUrl) {
                        $videoUrl = $url;
                    } elseif ($type === 'image') {
                        $imageUrl = $imageUrl ?: $url;
                        $thumbnailUrl = $thumbnailUrl ?: $url;
                    }
                }
            }
            if (! $imageUrl && $thumbnailUrl) {
                $imageUrl = $thumbnailUrl;
            }
        }

        foreach ($entry->link ?? [] as $linkNode) {
            $href = trim((string) ($linkNode['href'] ?? ''));
            $rel = strtolower(trim((string) ($linkNode['rel'] ?? '')));
            $typeAttr = (string) ($linkNode['type'] ?? '');
            if ($href === '') {
                continue;
            }
            $type = $this->guessMediaType($href, $typeAttr);
            if (($rel === 'enclosure' || $rel === 'related' || $type !== null) && $type === 'video' && ! $videoUrl) {
                $videoUrl = $href;
            } elseif (($rel === 'enclosure' || $type === 'image') && $type === 'image' && ! $imageUrl) {
                $imageUrl = $href;
                $thumbnailUrl = $thumbnailUrl ?: $href;
            }
        }

        $this->mergeMediaFromHtml($html, $videoUrl, $imageUrl, $thumbnailUrl);

        return $this->finalizeExtractedMedia($videoUrl, $imageUrl, $thumbnailUrl);
    }

    /**
     * @return array{media_url:?string, media_type:?string, thumbnail_url:?string, image_url:?string}
     */
    private function finalizeExtractedMedia(?string $videoUrl, ?string $imageUrl, ?string $thumbnailUrl): array
    {
        // Drop watch-page / YouTube "video" candidates; keep any still for an image card.
        if ($videoUrl && ! $this->isDirectPlayableVideoUrl($videoUrl)) {
            $videoUrl = null;
        }

        $still = $imageUrl ?: $thumbnailUrl;
        if ($videoUrl) {
            return [
                'media_url' => $videoUrl,
                'media_type' => 'video',
                'thumbnail_url' => $thumbnailUrl ?: $still,
                'image_url' => $still,
            ];
        }

        if ($still) {
            return [
                'media_url' => $still,
                'media_type' => 'image',
                'thumbnail_url' => $thumbnailUrl ?: $still,
                'image_url' => $still,
            ];
        }

        return [
            'media_url' => null,
            'media_type' => null,
            'thumbnail_url' => $thumbnailUrl,
            'image_url' => null,
        ];
    }

    /**
     * True only for direct progressive/file video URLs the native player can open.
     * YouTube / youtu.be watch pages are never treated as inline video.
     */
    public function isDirectPlayableVideoUrl(?string $url): bool
    {
        $url = trim((string) $url);
        if ($url === '') {
            return false;
        }

        $parts = parse_url($url);
        if (! is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            return false;
        }

        $scheme = strtolower((string) $parts['scheme']);
        if ($scheme !== 'http' && $scheme !== 'https') {
            return false;
        }

        $host = strtolower((string) $parts['host']);
        if ($this->isExternalWatchVideoHost($host)) {
            return false;
        }

        $path = strtolower((string) ($parts['path'] ?? ''));

        return (bool) preg_match('/\.(mp4|m4v|mov|webm)(?:$|\/)/', $path);
    }

    private function looksLikeExternalWatchVideoUrl(?string $url): bool
    {
        $host = strtolower((string) (parse_url((string) $url, PHP_URL_HOST) ?: ''));

        return $host !== '' && $this->isExternalWatchVideoHost($host);
    }

    private function isExternalWatchVideoHost(string $host): bool
    {
        return $host === 'youtu.be'
            || $host === 'youtube.com'
            || str_ends_with($host, '.youtube.com')
            || str_contains($host, 'youtube-nocookie.com');
    }

    private function mergeMediaFromHtml(string $html, ?string &$videoUrl, ?string &$imageUrl, ?string &$thumbnailUrl): void
    {
        if (trim($html) === '') {
            return;
        }
        if (! $videoUrl) {
            $fromHtmlVideo = $this->extractVideoFromHtml($html);
            if ($fromHtmlVideo) {
                $videoUrl = $fromHtmlVideo;
            }
        }
        $fromHtmlImage = $this->extractImageFromHtml($html);
        if ($fromHtmlImage) {
            $imageUrl = $imageUrl ?: $fromHtmlImage;
            $thumbnailUrl = $thumbnailUrl ?: $fromHtmlImage;
        }
    }

    /**
     * Absorb media:thumbnail / media:content children (and prefer isDefault images).
     */
    private function absorbMediaRssNodes(
        \SimpleXMLElement $media,
        ?string &$videoUrl,
        ?string &$imageUrl,
        ?string &$thumbnailUrl
    ): void {
        foreach ($media->thumbnail ?? [] as $thumb) {
            $url = trim((string) ($thumb->attributes()->url ?? ''));
            if ($url !== '' && ! $thumbnailUrl) {
                $thumbnailUrl = $url;
            }
        }
        $defaultImage = null;
        foreach ($media->content ?? [] as $content) {
            $url = trim((string) ($content->attributes()->url ?? ''));
            if ($url === '') {
                continue;
            }
            $type = $this->guessMediaType(
                $url,
                (string) ($content->attributes()->type ?? ''),
                (string) ($content->attributes()->medium ?? '')
            );
            $isDefault = strtolower((string) ($content->attributes()->isDefault ?? '')) === 'true';
            if ($type === 'video' && ! $videoUrl) {
                $videoUrl = $url;
            } elseif ($type === 'image') {
                if ($isDefault) {
                    $defaultImage = $url;
                }
                $imageUrl = $imageUrl ?: $url;
                $thumbnailUrl = $thumbnailUrl ?: $url;
            }
        }
        if ($defaultImage) {
            $imageUrl = $defaultImage;
            $thumbnailUrl = $thumbnailUrl ?: $defaultImage;
        }
    }

    /** @var list<string> */
    private const TEXT_CARD_STYLES = [
        'solid-black',
        'gradient-sunset',
        'gradient-midnight',
        'gradient-amber',
        'gradient-emerald',
        'minimal-charcoal',
    ];

    private function pickTextCardStyle(string $seed): string
    {
        $styles = self::TEXT_CARD_STYLES;
        $index = abs((int) crc32($seed)) % count($styles);

        return $styles[$index];
    }

    private function normalizeMediaType(mixed $type, ?string $url): ?string
    {
        $normalized = strtolower(trim((string) $type));
        if ($normalized === 'video') {
            return $this->isDirectPlayableVideoUrl($url) ? 'video' : null;
        }
        if ($normalized === 'image') {
            return 'image';
        }

        return $this->guessMediaType((string) $url, $normalized);
    }

    private function guessMediaType(string $url, string $mimeOrType = '', string $medium = ''): ?string
    {
        $mime = strtolower(trim($mimeOrType));
        $medium = strtolower(trim($medium));
        // RSS often tags YouTube watch pages as medium=video / video/* — only accept
        // genuine file URLs the in-app player can play.
        if ($medium === 'video' || str_starts_with($mime, 'video/')) {
            return $this->isDirectPlayableVideoUrl($url) ? 'video' : null;
        }
        if ($medium === 'image' || str_starts_with($mime, 'image/')) {
            return 'image';
        }
        // Skip audio-only podcast enclosures (e.g. current TED talks.rss).
        if ($medium === 'audio' || str_starts_with($mime, 'audio/')) {
            return null;
        }

        if ($this->isDirectPlayableVideoUrl($url)) {
            return 'video';
        }
        $path = strtolower((string) (parse_url($url, PHP_URL_PATH) ?? ''));
        if (preg_match('/\.(jpe?g|png|gif|webp|avif)(\?|$)/', $path)) {
            return 'image';
        }

        return null;
    }

    private function extractImageFromHtml(string $html): ?string
    {
        if ($html === '' || ! preg_match_all('/<img[^>]+src=["\']([^"\']+)["\']/i', $html, $matches)) {
            return null;
        }
        foreach ($matches[1] ?? [] as $raw) {
            $url = html_entity_decode(trim((string) $raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            if ($url === '' || str_starts_with(strtolower($url), 'data:')) {
                continue;
            }
            if (preg_match('/(pixel|1x1|tracking|spacer|blank\.gif)/i', $url)) {
                continue;
            }

            return $url;
        }

        return null;
    }

    private function extractVideoFromHtml(string $html): ?string
    {
        if ($html === '') {
            return null;
        }
        if (preg_match('/<(?:video|source)[^>]+src=["\']([^"\']+\.mp4[^"\']*)["\']/i', $html, $matches)) {
            $url = html_entity_decode(trim((string) ($matches[1] ?? '')), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            if ($this->isDirectPlayableVideoUrl($url)) {
                return $url;
            }
        }
        if (preg_match('/(?:href|src)=["\']([^"\']+\.mp4(?:\?[^"\']*)?)["\']/i', $html, $matches)) {
            $url = html_entity_decode(trim((string) ($matches[1] ?? '')), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            if ($this->isDirectPlayableVideoUrl($url)) {
                return $url;
            }
        }

        return null;
    }
}
