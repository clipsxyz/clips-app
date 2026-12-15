<?php

namespace Tests\Unit;

use App\Services\LocationCacheService;
use App\Services\PlacePhotoService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PlacePhotoServiceTest extends TestCase
{
    use RefreshDatabase;

    public function test_resolve_photo_name_from_place_details_is_cached(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            $url = $request->url();
            if (str_contains($url, '/media')) {
                return Http::response('nope', 500);
            }
            if (str_contains($url, '/places/ChIJTest')) {
                return Http::response([
                    'id' => 'ChIJTest',
                    'photos' => [
                        ['name' => 'places/ChIJTest/photos/ABC123'],
                    ],
                ], 200);
            }

            return Http::response(['error' => 'unexpected '.$url], 404);
        });

        $cache = new LocationCacheService;
        $service = new PlacePhotoService($cache);
        $first = $service->resolvePhotoName('ChIJTest', null);
        $this->assertSame('places/ChIJTest/photos/ABC123', $first);
        $this->assertDatabaseHas('cached_locations', [
            'query_type' => 'details',
            'place_id' => 'ChIJTest',
        ]);

        Http::fake(function () {
            return Http::response(['error' => 'should-not-call'], 500);
        });
        $second = $service->resolvePhotoName('ChIJTest', null);
        $this->assertSame($first, $second);
    }

    public function test_resolve_photo_name_from_text_search_when_no_place_id(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake([
            'places.googleapis.com/v1/places:searchText' => Http::response([
                'places' => [
                    [
                        'id' => 'places/ChIJDublin',
                        'photos' => [
                            ['name' => 'places/ChIJDublin/photos/XYZ'],
                        ],
                    ],
                ],
            ], 200),
        ]);

        $service = new PlacePhotoService(new LocationCacheService);
        $name = $service->resolvePhotoName(null, 'Dublin');

        $this->assertSame('places/ChIJDublin/photos/XYZ', $name);
    }

    public function test_falls_back_to_legacy_find_place_when_new_api_denied(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            $url = $request->url();
            if (str_contains($url, 'places.googleapis.com')) {
                return Http::response(['error' => ['code' => 403]], 403);
            }
            if (str_contains($url, 'findplacefromtext')) {
                return Http::response([
                    'status' => 'OK',
                    'candidates' => [
                        [
                            'place_id' => 'ChIJDublinLegacy',
                            'photos' => [
                                ['photo_reference' => 'LEGACY_REF_DUBLIN'],
                            ],
                        ],
                    ],
                ], 200);
            }

            return Http::response(['error' => 'unexpected '.$url], 404);
        });

        $service = new PlacePhotoService(new LocationCacheService);
        $handle = $service->resolvePhotoHandle(null, 'Dublin');

        $this->assertSame(['legacy_ref' => 'LEGACY_REF_DUBLIN'], $handle);
    }

    public function test_public_photo_path_prefers_place_id(): void
    {
        $service = new PlacePhotoService;
        $this->assertSame(
            '/search/places/photo?place_id=ChIJTest',
            $service->publicPhotoPath('ChIJTest', 'Dublin')
        );
        $this->assertSame(
            '/search/places/photo?q=Dublin',
            $service->publicPhotoPath(null, 'Dublin')
        );
        $this->assertNull($service->publicPhotoPath(null, null));
    }

    public function test_place_photo_endpoint_streams_image_bytes(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            $url = $request->url();
            if (str_contains($url, '/photos/') && str_contains($url, '/media')) {
                return Http::response('fake-jpeg-bytes', 200, ['Content-Type' => 'image/jpeg']);
            }
            if (preg_match('#/places/ChIJImg$#', parse_url($url, PHP_URL_PATH) ?? '')) {
                return Http::response([
                    'id' => 'ChIJImg',
                    'photos' => [
                        ['name' => 'places/ChIJImg/photos/P1'],
                    ],
                ], 200);
            }

            return Http::response(['error' => 'unexpected '.$url], 404);
        });

        $response = $this->get('/api/search/places/photo?place_id=ChIJImg');
        $response->assertOk();
        $this->assertSame('image/jpeg', $response->headers->get('Content-Type'));
        $this->assertSame('fake-jpeg-bytes', $response->getContent());
        $cacheControl = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('max-age=2592000', $cacheControl);
        $this->assertStringContainsString('public', $cacheControl);
        $this->assertStringContainsString('immutable', $cacheControl);
    }

    public function test_place_photo_endpoint_streams_legacy_photo_bytes(): void
    {
        config(['services.google_maps.api_key' => 'test-key']);

        Http::fake(function (\Illuminate\Http\Client\Request $request) {
            $url = $request->url();
            if (str_contains($url, 'places.googleapis.com')) {
                return Http::response(['error' => ['code' => 403]], 403);
            }
            if (str_contains($url, 'findplacefromtext')) {
                return Http::response([
                    'status' => 'OK',
                    'candidates' => [
                        [
                            'place_id' => 'ChIJRome',
                            'photos' => [
                                ['photo_reference' => 'LEGACY_ROME_REF'],
                            ],
                        ],
                    ],
                ], 200);
            }
            if (str_contains($url, 'maps.googleapis.com/maps/api/place/photo')) {
                return Http::response('legacy-jpeg-bytes', 200, ['Content-Type' => 'image/jpeg']);
            }

            return Http::response(['error' => 'unexpected '.$url], 404);
        });

        $response = $this->get('/api/search/places/photo?q=Rome');
        $response->assertOk();
        $this->assertSame('image/jpeg', $response->headers->get('Content-Type'));
        $this->assertSame('legacy-jpeg-bytes', $response->getContent());
        $cacheControl = (string) $response->headers->get('Cache-Control');
        $this->assertStringContainsString('max-age=2592000', $cacheControl);
        $this->assertStringContainsString('public', $cacheControl);
        $this->assertStringContainsString('immutable', $cacheControl);

        // Second hit must be served from Laravel Cache (no further Google HTTP).
        Http::fake(function () {
            return Http::response(['error' => 'should-not-call'], 500);
        });
        $cached = $this->get('/api/search/places/photo?q=Rome');
        $cached->assertOk();
        $this->assertSame('legacy-jpeg-bytes', $cached->getContent());
    }
}
