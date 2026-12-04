<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Support\Providers\RouteServiceProvider as ServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Route;

class RouteServiceProvider extends ServiceProvider
{
    /**
     * The path to your application's "home" route.
     *
     * Typically, users are redirected here after authentication.
     *
     * @var string
     */
    public const HOME = '/home';

    /**
     * Define your route model bindings, pattern filters, and other route configuration.
     */
    public function boot(): void
    {
        RateLimiter::for('api', function (Request $request) {
            // Keep a strict ceiling in production, but give local/dev plenty of headroom so
            // normal app usage (feed + stories + boost on focus) can't trip a 429.
            // Local was still hitting Laravel's default "Too Many Attempts." during create
            // retries + Discover feed-counts polling from the webapp.
            $perMinute = $this->app->environment('production') ? 120 : 5000;

            return Limit::perMinute($perMinute)->by($request->user()?->id ?: $request->ip());
        });

        // Protect Google Maps Places / Geocoding proxy routes from accidental loops / bots.
        RateLimiter::for('location-search', function (Request $request) {
            $perMinute = $this->app->environment('production') ? 60 : 300;

            return Limit::perMinute($perMinute)->by($request->user()?->id ?: $request->ip());
        });

        $this->routes(function () {
            Route::middleware('api')
                ->prefix('api')
                ->group(base_path('routes/api.php'));

            Route::middleware('web')
                ->group(base_path('routes/web.php'));
        });
    }
}

