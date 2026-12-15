<?php

namespace App\Services;

use App\Models\CachedLocation;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * SQLite-backed Google Maps Places / Geocoding cache.
 * Stores responses for up to 30 days (Maps Platform caching policy).
 */
class LocationCacheService
{
    public const TTL_DAYS = 30;

    public function normalizeQuery(string $query): string
    {
        $trimmed = trim($query);
        if ($trimmed === '') {
            return '';
        }
        $lower = strtolower($trimmed);
        $collapsed = preg_replace('/\s+/u', ' ', $lower);

        return is_string($collapsed) ? $collapsed : $lower;
    }

    /**
     * Stable cache key from query type + normalized text / place_id + extras.
     *
     * @param  array<string, scalar|null>  $extra
     */
    public function makeKey(
        string $queryType,
        string $normalizedQuery = '',
        ?string $placeId = null,
        array $extra = []
    ): string {
        $parts = [
            'v1',
            $queryType,
            $normalizedQuery,
            $placeId !== null ? trim($placeId) : '',
        ];
        ksort($extra);
        foreach ($extra as $key => $value) {
            if ($value === null || $value === '') {
                continue;
            }
            $parts[] = $key.'='.(is_bool($value) ? ($value ? '1' : '0') : (string) $value);
        }

        return hash('sha256', implode('|', $parts));
    }

    /**
     * @return array<string, mixed>|list<mixed>|null
     */
    public function get(string $cacheKey): ?array
    {
        if (! $this->tableReady() || $cacheKey === '') {
            return null;
        }

        try {
            $row = CachedLocation::query()
                ->where('cache_key', $cacheKey)
                ->where('expires_at', '>', now())
                ->first();
        } catch (\Throwable $e) {
            Log::warning('location_cache.get failed', ['error' => $e->getMessage()]);

            return null;
        }

        if (! $row) {
            return null;
        }

        $payload = $row->response_json;
        if (! is_array($payload)) {
            return null;
        }

        return $payload;
    }

    /**
     * @param  array<string, mixed>|list<mixed>  $response
     */
    public function put(
        string $cacheKey,
        string $queryType,
        ?string $placeId,
        string $normalizedQuery,
        array $response
    ): void {
        if (! $this->tableReady() || $cacheKey === '') {
            return;
        }

        $placeId = is_string($placeId) ? trim($placeId) : '';
        $expiresAt = now()->addDays(self::TTL_DAYS);

        try {
            CachedLocation::query()->updateOrCreate(
                ['cache_key' => $cacheKey],
                [
                    'query_type' => $queryType,
                    'place_id' => $placeId !== '' ? $placeId : null,
                    'normalized_query' => $normalizedQuery !== '' ? mb_substr($normalizedQuery, 0, 500) : null,
                    'response_json' => $response,
                    'expires_at' => $expiresAt,
                ]
            );
        } catch (\Throwable $e) {
            Log::warning('location_cache.put failed', ['error' => $e->getMessage()]);
        }
    }

    /**
     * Return cached JSON or call $fetcher on miss and store the result.
     *
     * @param  callable(): (array<string, mixed>|list<mixed>|null)  $fetcher
     * @return array<string, mixed>|list<mixed>|null
     */
    public function remember(
        string $cacheKey,
        string $queryType,
        ?string $placeId,
        string $normalizedQuery,
        callable $fetcher
    ): ?array {
        $hit = $this->get($cacheKey);
        if ($hit !== null) {
            return $hit;
        }

        $fresh = $fetcher();
        if (! is_array($fresh)) {
            return null;
        }

        $this->put($cacheKey, $queryType, $placeId, $normalizedQuery, $fresh);

        return $fresh;
    }

    private function tableReady(): bool
    {
        // Do not memoize forever — PHPUnit RefreshDatabase remounts the schema
        // between tests, and a sticky false from an early boot would disable caching.
        try {
            return Schema::hasTable('cached_locations');
        } catch (\Throwable $_) {
            return false;
        }
    }
}
