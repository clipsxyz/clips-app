<?php

namespace Tests\Unit;

use App\Models\CachedLocation;
use App\Services\LocationCacheService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class LocationCacheServiceTest extends TestCase
{
    use RefreshDatabase;

    public function test_normalize_query_trims_lowercases_and_collapses_whitespace(): void
    {
        $service = new LocationCacheService;

        $this->assertSame('dublin ireland', $service->normalizeQuery("  Dublin   Ireland\n"));
        $this->assertSame('', $service->normalizeQuery('   '));
    }

    public function test_remember_returns_cached_json_without_calling_fetcher_twice(): void
    {
        $service = new LocationCacheService;
        $normalized = $service->normalizeQuery('Dublin');
        $cacheKey = $service->makeKey('autocomplete', $normalized, null, ['types' => 'all']);

        $calls = 0;
        $payload = ['status' => 'OK', 'predictions' => [['description' => 'Dublin, Ireland', 'place_id' => 'abc']]];

        $first = $service->remember($cacheKey, 'autocomplete', null, $normalized, function () use (&$calls, $payload) {
            $calls++;

            return $payload;
        });
        $second = $service->remember($cacheKey, 'autocomplete', null, $normalized, function () use (&$calls) {
            $calls++;

            return ['status' => 'OK', 'predictions' => []];
        });

        $this->assertSame(1, $calls);
        $this->assertSame($payload, $first);
        $this->assertSame($payload, $second);
        $this->assertDatabaseHas('cached_locations', [
            'cache_key' => $cacheKey,
            'query_type' => 'autocomplete',
            'normalized_query' => 'dublin',
        ]);
        $this->assertTrue(
            CachedLocation::query()->where('cache_key', $cacheKey)->value('expires_at') > now()->addDays(29)
        );
    }

    public function test_expired_rows_are_ignored(): void
    {
        $service = new LocationCacheService;
        $normalized = 'cork';
        $cacheKey = $service->makeKey('geocode', $normalized);

        CachedLocation::query()->create([
            'cache_key' => $cacheKey,
            'query_type' => 'geocode',
            'place_id' => null,
            'normalized_query' => $normalized,
            'response_json' => ['status' => 'OK', 'results' => [['place_id' => 'stale']]],
            'expires_at' => now()->subMinute(),
        ]);

        $this->assertNull($service->get($cacheKey));
    }

    public function test_search_places_uses_cache_on_second_hit(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake([
            'maps.googleapis.com/maps/api/place/autocomplete/*' => Http::response([
                'status' => 'OK',
                'predictions' => [
                    [
                        'description' => 'Dublin, Ireland',
                        'place_id' => 'ChIJp0lN2XORXUgRPYxaio2_3Kg',
                        'types' => ['locality', 'political'],
                        'terms' => [
                            ['value' => 'Dublin'],
                            ['value' => 'Ireland'],
                        ],
                    ],
                ],
            ], 200),
        ]);

        $first = $this->getJson('/api/search/places?q=Dublin&limit=5&mode=all');
        $first->assertOk();
        $this->assertNotEmpty($first->json());

        $second = $this->getJson('/api/search/places?q=Dublin&limit=5&mode=all');
        $second->assertOk();
        $this->assertSame($first->json(), $second->json());

        Http::assertSentCount(1);
        $this->assertDatabaseCount('cached_locations', 1);
    }
}
