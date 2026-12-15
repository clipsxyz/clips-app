<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Resolve + proxy a Google Place thumbnail.
 *
 * Prefers Places API (New) when enabled on the key; falls back to legacy
 * Find Place / Place Details + Place Photo so thumbnails still work when
 * places.googleapis.com returns PERMISSION_DENIED.
 *
 * Caches the photo reference (not the API key) via LocationCacheService.
 */
class PlacePhotoService
{
    public const MAX_WIDTH_PX = 200;

    public function __construct(
        private readonly ?LocationCacheService $locationCache = null,
    ) {}

    private function cache(): LocationCacheService
    {
        return $this->locationCache ?? app(LocationCacheService::class);
    }

    private function apiKey(): string
    {
        $key = config('services.google_maps.api_key');

        return is_string($key) ? trim($key) : '';
    }

    /**
     * Resolve a cached photo handle for place_id and/or query text.
     * Returns ['legacy_ref' => string] or ['photo_name' => string] or null.
     *
     * @return array{legacy_ref?: string, photo_name?: string}|null
     */
    public function resolvePhotoHandle(?string $placeId, ?string $query): ?array
    {
        $apiKey = $this->apiKey();
        if ($apiKey === '') {
            return null;
        }

        $placeId = $this->normalizePlaceId((string) ($placeId ?? ''));
        $query = trim((string) ($query ?? ''));
        if ($placeId === '' && $query === '') {
            return null;
        }

        $cache = $this->cache();
        $normalized = $cache->normalizeQuery($placeId !== '' ? 'id:'.$placeId : $query);
        // query_type must be one of cached_locations enum: autocomplete|details|geocode
        $cacheKey = $cache->makeKey('details', $normalized, $placeId !== '' ? $placeId : null, [
            'kind' => 'place_photo_v2',
            'w' => (string) self::MAX_WIDTH_PX,
        ]);

        $payload = $cache->remember(
            $cacheKey,
            'details',
            $placeId !== '' ? $placeId : null,
            $normalized,
            function () use ($placeId, $query, $apiKey) {
                $handle = $this->lookupPhotoHandle($placeId, $query, $apiKey);
                if ($handle === null) {
                    return ['empty' => true];
                }

                return array_merge(['empty' => false], $handle);
            }
        );

        if (! is_array($payload) || ! empty($payload['empty'])) {
            return null;
        }

        $legacy = trim((string) ($payload['legacy_ref'] ?? ''));
        if ($legacy !== '') {
            return ['legacy_ref' => $legacy];
        }
        $name = trim((string) ($payload['photo_name'] ?? ''));
        if ($name !== '') {
            return ['photo_name' => $name];
        }

        return null;
    }

    /**
     * @return array{body: string, content_type: string}|null
     */
    public function fetchPhotoBytesFromHandle(array $handle): ?array
    {
        $apiKey = $this->apiKey();
        if ($apiKey === '') {
            return null;
        }

        $legacy = trim((string) ($handle['legacy_ref'] ?? ''));
        if ($legacy !== '') {
            return $this->fetchLegacyPhotoBytes($legacy, $apiKey);
        }

        $photoName = trim((string) ($handle['photo_name'] ?? ''));
        if ($photoName !== '') {
            return $this->fetchNewApiPhotoBytes($photoName, $apiKey);
        }

        return null;
    }

    /**
     * Resolve + fetch thumbnail bytes, caching the 200px payload in Laravel Cache for 30 days
     * so repeat views skip Google entirely (file cache — not the live sqlite DB).
     *
     * @return array{body: string, content_type: string}|null
     */
    public function resolveAndFetch(?string $placeId, ?string $query): ?array
    {
        $placeId = $this->normalizePlaceId((string) ($placeId ?? ''));
        $query = trim((string) ($query ?? ''));
        if ($placeId === '' && $query === '') {
            return null;
        }

        $cacheKey = 'place_photo_bytes_v1:'.hash(
            'sha256',
            ($placeId !== '' ? 'id:'.$placeId : 'q:'.$query).'|w:'.self::MAX_WIDTH_PX
        );

        $cached = Cache::get($cacheKey);
        if (is_array($cached) && is_string($cached['body'] ?? null) && ($cached['body'] ?? '') !== '') {
            return [
                'body' => $cached['body'],
                'content_type' => $this->safeImageContentType(
                    (string) ($cached['content_type'] ?? 'image/jpeg')
                ),
            ];
        }

        $handle = $this->resolvePhotoHandle(
            $placeId !== '' ? $placeId : null,
            $query !== '' ? $query : null
        );
        if ($handle === null) {
            return null;
        }

        $bytes = $this->fetchPhotoBytesFromHandle($handle);
        if ($bytes === null) {
            return null;
        }

        Cache::put($cacheKey, [
            'body' => $bytes['body'],
            'content_type' => $bytes['content_type'],
        ], now()->addDays(30));

        return $bytes;
    }

    /** @deprecated use resolvePhotoHandle */
    public function resolvePhotoName(?string $placeId, ?string $query): ?string
    {
        $handle = $this->resolvePhotoHandle($placeId, $query);
        if ($handle === null) {
            return null;
        }

        return $handle['photo_name'] ?? $handle['legacy_ref'] ?? null;
    }

    /** @deprecated use fetchPhotoBytesFromHandle */
    public function fetchPhotoBytes(string $photoName): ?array
    {
        if (str_starts_with($photoName, 'places/')) {
            return $this->fetchPhotoBytesFromHandle(['photo_name' => $photoName]);
        }

        return $this->fetchPhotoBytesFromHandle(['legacy_ref' => $photoName]);
    }

    /**
     * Relative API path the client can load in <Image> without seeing the Google key.
     */
    public function publicPhotoPath(?string $placeId, ?string $query): ?string
    {
        $placeId = $this->normalizePlaceId((string) ($placeId ?? ''));
        $query = trim((string) ($query ?? ''));
        if ($placeId === '' && $query === '') {
            return null;
        }
        if ($placeId !== '') {
            return '/search/places/photo?place_id='.rawurlencode($placeId);
        }

        return '/search/places/photo?q='.rawurlencode($query);
    }

    /**
     * @return array{legacy_ref?: string, photo_name?: string}|null
     */
    private function lookupPhotoHandle(string $placeId, string $query, string $apiKey): ?array
    {
        // 1) Places API (New) — only when the key has access.
        if ($placeId !== '') {
            $newName = $this->photoNameFromPlaceDetailsNew($placeId, $apiKey);
            if ($newName !== null) {
                return ['photo_name' => $newName];
            }
        }
        if ($query !== '') {
            $newName = $this->photoNameFromTextSearchNew($query, $apiKey);
            if ($newName !== null) {
                return ['photo_name' => $newName];
            }
        }

        // 2) Legacy Places — Find Place / Details with photos.
        if ($placeId !== '') {
            $ref = $this->legacyPhotoRefFromDetails($placeId, $apiKey);
            if ($ref !== null) {
                return ['legacy_ref' => $ref];
            }
        }
        if ($query !== '') {
            $ref = $this->legacyPhotoRefFromFindPlace($query, $apiKey);
            if ($ref !== null) {
                return ['legacy_ref' => $ref];
            }
        }

        return null;
    }

    private function photoNameFromPlaceDetailsNew(string $placeId, string $apiKey): ?string
    {
        $payload = $this->placesGetNew(
            'https://places.googleapis.com/v1/places/'.$placeId,
            'id,photos',
            $apiKey
        );
        if (! is_array($payload)) {
            return null;
        }

        return $this->firstNewPhotoName($payload['photos'] ?? null);
    }

    private function photoNameFromTextSearchNew(string $query, string $apiKey): ?string
    {
        $payload = $this->placesPostNew(
            'https://places.googleapis.com/v1/places:searchText',
            [
                'textQuery' => $query,
                'maxResultCount' => 1,
            ],
            'places.id,places.photos',
            $apiKey
        );
        if (! is_array($payload)) {
            return null;
        }
        $places = is_array($payload['places'] ?? null) ? $payload['places'] : [];
        $first = $places[0] ?? null;
        if (! is_array($first)) {
            return null;
        }

        return $this->firstNewPhotoName($first['photos'] ?? null);
    }

    private function legacyPhotoRefFromDetails(string $placeId, string $apiKey): ?string
    {
        $payload = $this->googleGetLegacy('https://maps.googleapis.com/maps/api/place/details/json', [
            'place_id' => $placeId,
            'fields' => 'photos',
            'key' => $apiKey,
        ]);
        if (! is_array($payload) || ($payload['status'] ?? '') !== 'OK') {
            return null;
        }
        $result = is_array($payload['result'] ?? null) ? $payload['result'] : [];

        return $this->firstLegacyPhotoRef($result['photos'] ?? null);
    }

    private function legacyPhotoRefFromFindPlace(string $query, string $apiKey): ?string
    {
        $payload = $this->googleGetLegacy('https://maps.googleapis.com/maps/api/place/findplacefromtext/json', [
            'input' => $query,
            'inputtype' => 'textquery',
            'fields' => 'place_id,photos',
            'key' => $apiKey,
        ]);
        if (! is_array($payload) || ($payload['status'] ?? '') !== 'OK') {
            return null;
        }
        $candidates = is_array($payload['candidates'] ?? null) ? $payload['candidates'] : [];
        $first = $candidates[0] ?? null;
        if (! is_array($first)) {
            return null;
        }
        $ref = $this->firstLegacyPhotoRef($first['photos'] ?? null);
        if ($ref !== null) {
            return $ref;
        }
        $placeId = trim((string) ($first['place_id'] ?? ''));
        if ($placeId === '') {
            return null;
        }

        return $this->legacyPhotoRefFromDetails($placeId, $apiKey);
    }

    /**
     * @return array{body: string, content_type: string}|null
     */
    private function fetchLegacyPhotoBytes(string $photoReference, string $apiKey): ?array
    {
        try {
            $response = Http::timeout(10)
                ->withOptions(['allow_redirects' => true])
                ->get('https://maps.googleapis.com/maps/api/place/photo', [
                    'maxwidth' => self::MAX_WIDTH_PX,
                    'photo_reference' => $photoReference,
                    'key' => $apiKey,
                ]);
            if (! $response->successful()) {
                return null;
            }
            $body = $response->body();
            if ($body === '') {
                return null;
            }

            return [
                'body' => $body,
                'content_type' => $this->safeImageContentType(
                    (string) ($response->header('Content-Type') ?: 'image/jpeg')
                ),
            ];
        } catch (\Throwable $e) {
            Log::warning('place_photo.legacy_fetch failed', ['error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * @return array{body: string, content_type: string}|null
     */
    private function fetchNewApiPhotoBytes(string $photoName, string $apiKey): ?array
    {
        $url = 'https://places.googleapis.com/v1/'.$photoName.'/media';

        try {
            $response = Http::timeout(10)
                ->withHeaders(['X-Goog-Api-Key' => $apiKey])
                ->withOptions(['allow_redirects' => true])
                ->get($url, [
                    'maxWidthPx' => self::MAX_WIDTH_PX,
                    'skipHttpRedirect' => false,
                ]);

            if ($response->successful()) {
                $body = $response->body();
                if ($body !== '' && ! str_starts_with(ltrim($body), '{')) {
                    return [
                        'body' => $body,
                        'content_type' => $this->safeImageContentType(
                            (string) ($response->header('Content-Type') ?: 'image/jpeg')
                        ),
                    ];
                }
            }

            $meta = Http::timeout(8)
                ->withHeaders(['X-Goog-Api-Key' => $apiKey])
                ->get($url, [
                    'maxWidthPx' => self::MAX_WIDTH_PX,
                    'skipHttpRedirect' => true,
                ]);
            if ($meta->ok()) {
                $json = $meta->json();
                $photoUri = is_array($json) ? trim((string) ($json['photoUri'] ?? '')) : '';
                if ($photoUri !== '') {
                    return $this->fetchUriBytes($photoUri);
                }
            }
        } catch (\Throwable $e) {
            Log::warning('place_photo.new_fetch failed', ['error' => $e->getMessage()]);
        }

        return null;
    }

    /**
     * @param  mixed  $photos
     */
    private function firstNewPhotoName(mixed $photos): ?string
    {
        if (! is_array($photos) || $photos === []) {
            return null;
        }
        $first = $photos[0] ?? null;
        if (! is_array($first)) {
            return null;
        }
        $name = trim((string) ($first['name'] ?? ''));

        return $name !== '' ? $name : null;
    }

    /**
     * @param  mixed  $photos
     */
    private function firstLegacyPhotoRef(mixed $photos): ?string
    {
        if (! is_array($photos) || $photos === []) {
            return null;
        }
        $first = $photos[0] ?? null;
        if (! is_array($first)) {
            return null;
        }
        $ref = trim((string) ($first['photo_reference'] ?? ''));

        return $ref !== '' ? $ref : null;
    }

    /**
     * @return array{body: string, content_type: string}|null
     */
    private function fetchUriBytes(string $uri): ?array
    {
        try {
            $response = Http::timeout(10)
                ->withOptions(['allow_redirects' => true])
                ->get($uri);
            if (! $response->successful()) {
                return null;
            }
            $body = $response->body();
            if ($body === '') {
                return null;
            }

            return [
                'body' => $body,
                'content_type' => $this->safeImageContentType(
                    (string) ($response->header('Content-Type') ?: 'image/jpeg')
                ),
            ];
        } catch (\Throwable $e) {
            Log::warning('place_photo.uri_bytes failed', ['error' => $e->getMessage()]);

            return null;
        }
    }

    /**
     * @param  array<string, scalar>  $query
     * @return array<string, mixed>|null
     */
    private function googleGetLegacy(string $url, array $query): ?array
    {
        try {
            $response = Http::timeout(8)->get($url, $query);
            if ($response->ok()) {
                $json = $response->json();

                return is_array($json) ? $json : null;
            }
        } catch (\Throwable $_) {
            // ignore
        }

        return null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function placesGetNew(string $url, string $fieldMask, string $apiKey): ?array
    {
        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'X-Goog-Api-Key' => $apiKey,
                    'X-Goog-FieldMask' => $fieldMask,
                ])
                ->get($url);
            if ($response->ok()) {
                $json = $response->json();

                return is_array($json) ? $json : null;
            }
        } catch (\Throwable $_) {
            // fall through
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $body
     * @return array<string, mixed>|null
     */
    private function placesPostNew(string $url, array $body, string $fieldMask, string $apiKey): ?array
    {
        try {
            $response = Http::timeout(8)
                ->withHeaders([
                    'X-Goog-Api-Key' => $apiKey,
                    'X-Goog-FieldMask' => $fieldMask,
                    'Content-Type' => 'application/json',
                ])
                ->post($url, $body);
            if ($response->ok()) {
                $json = $response->json();

                return is_array($json) ? $json : null;
            }
        } catch (\Throwable $_) {
            // fall through
        }

        return null;
    }

    private function normalizePlaceId(string $placeId): string
    {
        $placeId = trim($placeId);
        if (str_starts_with($placeId, 'places/')) {
            return substr($placeId, 7);
        }

        return $placeId;
    }

    private function safeImageContentType(string $contentType): string
    {
        $contentType = strtolower(trim(explode(';', $contentType)[0] ?? ''));
        if (in_array($contentType, ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'], true)) {
            return $contentType === 'image/jpg' ? 'image/jpeg' : $contentType;
        }

        return 'image/jpeg';
    }
}
