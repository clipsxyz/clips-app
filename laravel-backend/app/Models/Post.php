<?php

namespace App\Models;

use App\Support\LocationHierarchy;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class Post extends Model
{
    /**
     * Hops to walk below a region when resolving descendants. The gazetteer is
     * admin_level 0 (Country) -> 1|2 (County/Region) -> 3 (City/District), so four
     * levels covers the deepest possible chain. Also bounds parent_id cycles.
     */
    public const MAX_REGION_DEPTH = 4;

    use HasFactory, SoftDeletes;

    protected $keyType = 'string';

    public $incrementing = false;

    protected static function booted(): void
    {
        static::creating(function (Post $model) {
            if (empty($model->id)) {
                $model->id = (string) Str::uuid();
            }
            if (empty($model->public_share_token)) {
                $model->public_share_token = Str::random(48);
            }
        });

        // User posts + RSS ingestion both create via Eloquent — one hook covers both.
        static::created(function (Post $model) {
            static::dispatchLocationAlertsIfPublished($model);
        });

        // Scheduled → published uses update(), not create().
        static::updated(function (Post $model) {
            if (! $model->wasChanged('status')) {
                return;
            }
            static::dispatchLocationAlertsIfPublished($model);
        });
    }

    private static function dispatchLocationAlertsIfPublished(Post $model): void
    {
        $status = strtolower(trim((string) ($model->status ?? 'published')));
        if ($status !== '' && $status !== 'published') {
            return;
        }
        try {
            app(\App\Services\LocationAlertPushService::class)->notifyWatchersForPost($model);
        } catch (\Throwable $e) {
            \Log::warning('location_alert notify failed', [
                'post_id' => $model->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    protected $fillable = [
        'public_share_token',
        'user_id',
        'user_handle',
        'text_content',
        'media_url',
        'media_type',
        'thumbnail_url',
        'location_label',
        'location_local',
        'location_regional',
        'location_national',
        'location_iso2',
        'place_id',
        'width',
        'height',
        'aspect_ratio',
        'dominant_color',
        'gazetteer_region_id',
        'latitude',
        'longitude',
        'venue',
        'landmark',
        'social_format',
        'tags',
        'likes_count',
        'views_count',
        'comments_count',
        'shares_count',
        'reclips_count',
        'is_reclipped',
        'original_post_id',
        'original_user_handle',
        'reclipped_by',
        'banner_text',
        'stickers',
        'template_id',
        'media_items',
        'caption',
        'image_text',
        'text_style', // JSON: { "color": "#FFFFFF", "size": "medium", "background": "gradient-1" }
        'card_style', // solid-black | gradient-sunset | gradient-midnight | gradient-amber | gradient-emerald | minimal-charcoal
        'video_captions_enabled',
        'video_caption_text',
        'subtitles_enabled',
        'subtitle_text',
        'edit_timeline', // JSON: Edit timeline for hybrid editing pipeline (clips, trims, transitions, etc.)
        'render_job_id', // Reference to render job
        'final_video_url', // Final rendered video URL
        'music_track_id', // Reference to music track from library
        'music_attribution', // Attribution text for music track
        'link_preview', // JSON: server-resolved OG/oEmbed payload { url, title, description, image_url, source, ... }
        'link_url', // Optional explicit http(s) URL shown as a Learn more sticker on text-only cards
        'source_guid',
        'source_url',
        'source_type',
        'is_curated',
        'source_title',
        'source_publisher',
        'source_published_at',
        'source_metadata',
        'status',
        'scheduled_at',
        'is_boosted',
        'boosted_until',
        'boost_radius',
        'boost_tier',
    ];

    protected $casts = [
        'tags' => 'array',
        'stickers' => 'array',
        'media_items' => 'array',
        'link_preview' => 'array',
        'source_metadata' => 'array',
        'text_style' => 'array', // { "color": "#FFFFFF", "size": "medium", "background": "gradient-1" }
        'edit_timeline' => 'array', // Edit timeline for hybrid editing pipeline
        'likes_count' => 'integer',
        'views_count' => 'integer',
        'comments_count' => 'integer',
        'shares_count' => 'integer',
        'reclips_count' => 'integer',
        'is_reclipped' => 'boolean',
        'is_curated' => 'boolean',
        'is_boosted' => 'boolean',
        'boosted_until' => 'datetime',
        'boost_radius' => 'float',
        'video_captions_enabled' => 'boolean',
        'subtitles_enabled' => 'boolean',
        'latitude' => 'float',
        // Intrinsic media dimensions, read from container metadata on upload.
        // width/height are authoritative; aspect_ratio is a redundant convenience copy.
        'width' => 'integer',
        'height' => 'integer',
        'aspect_ratio' => 'float',
        'longitude' => 'float',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'scheduled_at' => 'datetime',
        'source_published_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    /**
     * JPEG poster for video grid tiles: stored column, then media_items poster, then image URL.
     */
    public function resolvedThumbnailUrl(): ?string
    {
        if (is_string($this->thumbnail_url) && trim($this->thumbnail_url) !== '') {
            return $this->thumbnail_url;
        }

        $items = is_array($this->media_items) ? $this->media_items : [];
        $first = is_array($items[0] ?? null) ? $items[0] : null;
        if (is_array($first)) {
            foreach (['posterUrl', 'poster_url', 'thumbnail_url', 'thumbnailUrl'] as $key) {
                if (! empty($first[$key]) && is_string($first[$key])) {
                    return $first[$key];
                }
            }
        }

        if ($this->media_type === 'image' && is_string($this->media_url) && $this->media_url !== '') {
            return $this->media_url;
        }

        return null;
    }

    /** withCount aliases so they do not collide with posts.likes_count columns. */
    public static function engagementWithCounts(): array
    {
        return [
            'likes as likes_rel_count',
            'comments as comments_rel_count',
            'shares as shares_rel_count',
            'views as views_rel_count',
            'reclips as reclips_rel_count',
        ];
    }

    /** Home tab refetches the feed; bump this so stale cached zeros are not served. */
    public static function bumpFeedCache(): void
    {
        Cache::put('feed_version', (int) Cache::get('feed_version', 0) + 1);
    }

    /**
     * Prefer the greater of the denormalized column and the relationship count.
     *
     * @param  array<string, mixed>  $postData
     * @param  array<string, mixed>  $attrs
     * @return array<string, mixed>
     */
    public static function applyEngagementCounts(array $postData, array $attrs): array
    {
        foreach (['likes', 'comments', 'shares', 'views', 'reclips'] as $metric) {
            $col = $metric.'_count';
            $rel = $metric.'_rel_count';
            // Comment totals include replies. Prefer the live row count when it was
            // loaded so a stale comments_count cannot outrank the actual thread.
            if ($metric === 'comments' && array_key_exists($rel, $attrs)) {
                $postData[$col] = (int) $attrs[$rel];
                continue;
            }
            $postData[$col] = max((int) ($attrs[$col] ?? $postData[$col] ?? 0), (int) ($attrs[$rel] ?? 0));
        }

        return $postData;
    }

    // Relationships
    public function user()
    {
        return $this->belongsTo(User::class);
    }

    /**
     * The gazetteer region this post was taken in.
     *
     * Nullable and not yet populated for most rows. scopeByLocation() matches this id
     * when a filter resolves to a gazetteer region, otherwise it LIKE-matches the
     * free-text location_label / venue / landmark strings. Author home city is ignored.
     */
    public function gazetteerRegion(): BelongsTo
    {
        return $this->belongsTo(GazetteerRegion::class, 'gazetteer_region_id');
    }

    public function comments()
    {
        return $this->hasMany(Comment::class);
    }

    public function likes()
    {
        return $this->belongsToMany(User::class, 'post_likes')
            ->withTimestamps();
    }

    public function bookmarks()
    {
        return $this->belongsToMany(User::class, 'post_bookmarks')
            ->withTimestamps();
    }

    public function shares()
    {
        return $this->belongsToMany(User::class, 'post_shares')
            ->withTimestamps();
    }

    public function views()
    {
        return $this->belongsToMany(User::class, 'post_views')
            ->withTimestamps();
    }

    public function reclips()
    {
        return $this->belongsToMany(User::class, 'post_reclips')
            ->withPivot('user_handle')
            ->withTimestamps();
    }

    public function originalPost()
    {
        return $this->belongsTo(Post::class, 'original_post_id');
    }

    public function reclippedPosts()
    {
        return $this->hasMany(Post::class, 'original_post_id');
    }

    // Tagged users relationship (many-to-many)
    public function taggedUsers()
    {
        return $this->belongsToMany(User::class, 'post_tagged_users')
            ->withPivot('id', 'user_handle')
            ->withTimestamps();
    }

    /**
     * Attach tagged users with required pivot UUID (post_tagged_users.id is NOT NULL).
     *
     * @param  array<string, string>  $userIdToHandle  user id => handle
     */
    public function attachTaggedUsersPivot(array $userIdToHandle): void
    {
        if ($userIdToHandle === []) {
            return;
        }

        $payload = [];
        foreach ($userIdToHandle as $userId => $handle) {
            if ($this->taggedUsers()->where('user_id', $userId)->exists()) {
                continue;
            }
            $payload[$userId] = [
                'id' => (string) Str::uuid(),
                'user_handle' => $handle,
            ];
        }

        if ($payload !== []) {
            $this->taggedUsers()->attach($payload);
        }
    }

    // Music track relationship
    public function musicTrack()
    {
        return $this->belongsTo(Music::class, 'music_track_id');
    }

    // Scopes
    public function scopeNotReclipped($query)
    {
        return $query->where('is_reclipped', false);
    }

    /** Public feeds only. Scheduled posts stay off the feed until the publisher runs. */
    public function scopePublished($query)
    {
        return $query->where('status', 'published');
    }

    public function scopeByLocation($query, $location)
    {
        $raw = trim((string) $location);
        if ($raw === '') {
            return $query;
        }

        // Curated RSS posts are tagged by story location (often "United States"),
        // while the app tab may be an alias ("USA"). Match all country aliases/cities.
        // Short aliases like "us" must not substring-match "Jerusalem".
        $applyLocationNeedles = function ($q, array $needles, array $columns) {
            foreach ($needles as $needle) {
                $needle = trim((string) $needle);
                if ($needle === '') {
                    continue;
                }
                $needleLower = strtolower($needle);
                foreach ($columns as $column) {
                    // Word-boundary style match so "usa" does not hit "Jerusalem".
                    $q->orWhereRaw(
                        "LOWER(' ' || REPLACE(REPLACE(REPLACE(COALESCE({$column}, ''), ',', ' '), '-', ' '), '.', ' ') || ' ') LIKE ?",
                        ['% '.$needleLower.' %']
                    );
                }
            }
        };

        $curatedMatch = function ($q) use ($raw, $applyLocationNeedles) {
            // Country/region feeds include contained cities (California → Los Angeles).
            $needles = LocationHierarchy::needlesForLocationFilter($raw);
            if ($needles === []) {
                $needles = [$raw];
            }

            $q->where('is_curated', true)
                ->where(function ($curated) use ($needles, $applyLocationNeedles) {
                    $applyLocationNeedles($curated, $needles, [
                        'location_local',
                        'location_regional',
                        'location_national',
                        'location_iso2',
                        'location_label',
                        'venue',
                        'landmark',
                    ]);
                });
        };

        $applyCachedRadius = function ($q, string $placeLabel) {
            try {
                $maps = app(\App\Services\GoogleMapsLocationService::class);
                $centroid = $maps->centroidByLabel($placeLabel);
                if (! is_array($centroid)) {
                    return;
                }
                $lat = isset($centroid['latitude']) ? (float) $centroid['latitude'] : null;
                $lng = isset($centroid['longitude']) ? (float) $centroid['longitude'] : null;
                if ($lat === null || $lng === null) {
                    return;
                }
                // ~12km bounding box — cache-only, no live Google call on the feed path.
                $latDelta = 0.11;
                $lngDelta = 0.11 / max(0.2, cos(deg2rad($lat)));
                $q->orWhere(function ($geo) use ($lat, $lng, $latDelta, $lngDelta) {
                    $geo->whereNotNull('latitude')
                        ->whereNotNull('longitude')
                        ->whereBetween('latitude', [$lat - $latDelta, $lat + $latDelta])
                        ->whereBetween('longitude', [$lng - $lngDelta, $lng + $lngDelta]);
                });
            } catch (\Throwable $e) {
                // Feed must stay fast even if centroid lookup fails.
            }
        };

        // Venue / landmark feeds: keep the SQLite match tight (tag columns only).
        // Parent-city / author-profile expansion is handled as an explicit fallback in
        // PostController so the client location-guard does not discard whole pages and
        // walk the cursor for ~12s on empty venues.
        if (str_starts_with(strtolower($raw), 'venue:')) {
            $needle = $this->primaryPlaceTag(trim(substr($raw, 6)));
            if ($needle === '') {
                return $query;
            }

            return $query->where(function ($q) use ($needle, $applyCachedRadius) {
                $q->where('venue', 'LIKE', "%{$needle}%")
                    ->orWhereRaw('LOWER(TRIM(venue)) = ?', [strtolower($needle)])
                    ->orWhere('landmark', 'LIKE', "%{$needle}%")
                    ->orWhere('location_label', 'LIKE', "%{$needle}%");
                $applyCachedRadius($q, $needle);
            });
        }

        if (str_starts_with(strtolower($raw), 'landmark:')) {
            $needle = $this->primaryPlaceTag(trim(substr($raw, 9)));
            if ($needle === '') {
                return $query;
            }

            return $query->where(function ($q) use ($needle, $applyCachedRadius) {
                $q->where('landmark', 'LIKE', "%{$needle}%")
                    ->orWhereRaw('LOWER(TRIM(landmark)) = ?', [strtolower($needle)])
                    ->orWhere('venue', 'LIKE', "%{$needle}%")
                    ->orWhere('location_label', 'LIKE', "%{$needle}%");
                $applyCachedRadius($q, $needle);
            });
        }

        // Discover / Switch Feed: author signup location + post place tags for
        // neighborhoods/venues that arrive without a venue:/landmark: prefix.
        $needle = $raw;

        if (LocationHierarchy::isCountry($needle) || LocationHierarchy::isRegion($needle)) {
            $needles = LocationHierarchy::needlesForLocationFilter($needle);
            $isRepublicOfIreland = LocationHierarchy::canonicalCountryKey($needle) === 'ireland';

            // Author passport OR structured post place tags (not venue/label — avoids
            // tourist check-ins pulling an Irish author onto Spain). Curated RSS last.
            $query->where(function ($outer) use ($needles, $curatedMatch, $applyLocationNeedles) {
                $outer->whereHas('user', function ($uq) use ($needles, $applyLocationNeedles) {
                    $uq->where(function ($profile) use ($needles, $applyLocationNeedles) {
                        $applyLocationNeedles($profile, $needles, [
                            'location_national',
                            'location_regional',
                            'location_local',
                            'location_iso2',
                        ]);
                    });
                })
                    ->orWhere(function ($postPlace) use ($needles, $applyLocationNeedles) {
                        $applyLocationNeedles($postPlace, $needles, [
                            'location_national',
                            'location_regional',
                            'location_local',
                            'location_iso2',
                        ]);
                    })
                    ->orWhere($curatedMatch);
            });

            // "Northern Ireland" contains the word "ireland", so LIKE '% ireland %'
            // leaks UK / Northern Ireland posts into the Republic of Ireland feed.
            // Organic posts by Republic of Ireland residents still stay on the Ireland
            // national feed even when tagged with a UK place (e.g. Manchester / London),
            // matching Paris / California tags and the Local / Regional feeds.
            if ($isRepublicOfIreland) {
                $query->where(function ($roi) {
                    $roi->where(function ($irishAuthorOrganic) {
                        $irishAuthorOrganic->where(function ($notCurated) {
                            $notCurated->whereNull('is_curated')
                                ->orWhere('is_curated', false);
                        })
                            ->whereRaw("LOWER(COALESCE(source_type, 'user')) != 'rss'")
                            ->whereHas('user', function ($uq) {
                                $uq->where(function ($nat) {
                                    $nat->whereRaw("LOWER(TRIM(COALESCE(location_national, ''))) IN ('ireland', 'eire', 'éire', 'republic of ireland')")
                                        ->orWhereRaw("LOWER(TRIM(COALESCE(location_iso2, ''))) = 'ie'");
                                })
                                    ->whereRaw("LOWER(TRIM(COALESCE(location_national, ''))) NOT IN ('united kingdom', 'uk', 'gb', 'great britain', 'britain', 'northern ireland')")
                                    ->whereRaw("LOWER(TRIM(COALESCE(location_iso2, ''))) != 'gb'")
                                    ->whereRaw("LOWER(COALESCE(location_regional, '')) NOT LIKE '%northern ireland%'")
                                    ->whereRaw("LOWER(COALESCE(location_local, '')) NOT LIKE '%northern ireland%'");
                            });
                    })->orWhere(function ($nonIrishAuthorRoiCheck) {
                        $nonIrishAuthorRoiCheck->whereRaw("LOWER(TRIM(COALESCE(location_national, ''))) NOT IN ('united kingdom', 'uk', 'gb', 'great britain', 'britain', 'northern ireland')")
                            ->whereRaw("LOWER(TRIM(COALESCE(location_iso2, ''))) != 'gb'")
                            ->whereRaw("LOWER(COALESCE(location_local, '')) NOT LIKE '%northern ireland%'")
                            ->whereRaw("LOWER(COALESCE(location_regional, '')) NOT LIKE '%northern ireland%'")
                            ->whereRaw("LOWER(COALESCE(location_label, '')) NOT LIKE '%northern ireland%'")
                            ->where(function ($authorCheck) {
                                $authorCheck->whereRaw("LOWER(TRIM(COALESCE(location_national, ''))) IN ('ireland', 'eire', 'éire', 'republic of ireland')")
                                    ->orWhereDoesntHave('user', function ($uq) {
                                        $uq->whereRaw("LOWER(TRIM(COALESCE(location_national, ''))) IN ('united kingdom', 'uk', 'gb', 'great britain', 'britain', 'northern ireland')")
                                            ->orWhereRaw("LOWER(TRIM(COALESCE(location_iso2, ''))) = 'gb'")
                                            ->orWhereRaw("LOWER(COALESCE(location_regional, '')) LIKE '%northern ireland%'")
                                            ->orWhereRaw("LOWER(COALESCE(location_local, '')) LIKE '%northern ireland%'");
                                    });
                            });
                    });
                });
            }

            return $query;
        }

        $needles = LocationHierarchy::needlesForLocationFilter($needle);
        if ($needles === []) {
            $needles = [$needle];
        }

        return $query->where(function ($outer) use ($needle, $needles, $curatedMatch, $applyLocationNeedles, $applyCachedRadius) {
            $outer->whereHas('user', function ($uq) use ($needles, $applyLocationNeedles) {
                $uq->where(function ($profile) use ($needles, $applyLocationNeedles) {
                    $applyLocationNeedles($profile, $needles, [
                        'location_local',
                        'location_regional',
                        'location_iso2',
                    ]);
                });
            })
                ->orWhere(function ($postPlace) use ($needles, $applyLocationNeedles) {
                    $applyLocationNeedles($postPlace, $needles, [
                        'location_local',
                        'location_regional',
                        'location_label',
                        'venue',
                        'landmark',
                    ]);
                })
                ->orWhere($curatedMatch);
            $applyCachedRadius($outer, $needle);
        });
    }

    /**
     * Gazetteer region ids whose official name, slug, or alias matches $needle,
     * plus descendants so a country/county filter includes tagged city posts.
     *
     * @return array<int>
     */
    private function regionIdsMatchingLocationName(string $needle): array
    {
        $trimmed = trim($needle);
        if ($trimmed === '' || ! Schema::hasTable('gazetteer_regions')) {
            return [];
        }

        try {
            $matched = GazetteerRegion::query()
                ->where(function ($q) use ($trimmed) {
                    $q->where('name', 'LIKE', "%{$trimmed}%")
                        ->orWhere('slug', 'LIKE', '%'.Str::slug($trimmed).'%')
                        ->orWhereHas('aliases', function ($aq) use ($trimmed) {
                            $aq->where('alias', 'LIKE', "%{$trimmed}%");
                        });
                })
                ->pluck('id')
                ->all();
        } catch (\Throwable $e) {
            return [];
        }

        $ids = [];
        foreach ($matched as $id) {
            $ids = array_merge($ids, $this->regionIdsWithDescendants($id));
        }

        return array_values(array_unique($ids));
    }

    /**
     * Short place label for venue/landmark feed filters (drop ", City, Country" suffix).
     */
    private function primaryPlaceTag(string $raw): string
    {
        $primary = trim(explode(',', $raw)[0] ?? $raw);
        $primary = preg_replace(
            '/\s+(railway station|train station|bus station|metro station|airport|international airport|station)$/i',
            '',
            $primary
        ) ?? $primary;

        return trim($primary);
    }

    public function scopeFollowing($query, $userId)
    {
        return $query->whereHas('user.followers', function ($q) use ($userId) {
            $q->where('follower_id', $userId);
        });
    }

    /**
     * Posts tagged with $regionId directly, OR tagged with any region beneath it.
     *
     * The gazetteer is a Country (admin_level 0) -> County (1) -> City (3) tree linked by
     * gazetteer_regions.parent_id. There is no materialised path column, so descendants
     * are resolved by walking parent_id downwards one level per query and accumulating
     * ids until a level comes back empty.
     *
     * Deliberately self-contained: nothing in the existing feed path calls this yet and
     * no controller or route has been wired up to it.
     *
     * Fails closed. A null, empty or non-numeric $regionId yields NO posts rather than
     * all posts, so a missing filter value can never silently return the whole feed.
     * scopeByLocation() returns the query untouched for an empty string, which is fine
     * for a text search but the wrong direction for a scoping filter.
     *
     * The walk is bounded at 4 levels, matching the admin_level 0-3 design, and that
     * bound is also what makes this safe against a parent_id cycle:
     * gazetteer_regions.parent_id is a plain self-referencing FK with nothing stopping
     * A -> B -> A, and an unbounded walk would never terminate. A cycle truncates the
     * result set rather than hanging.
     *
     * NULL gazetteer_region_id never matches (SQL three-valued logic), so untagged posts
     * are excluded from every region filter.
     *
     * Uses whereIntegerInRaw-style accumulation via orWhereIn, so this stays a single
     * posts query plus one gazetteer_regions query per level -- no recursive CTE, which
     * would need different SQL on pgsql vs mysql and does not exist in older MySQL.
     *
     * @param  int|string|null  $regionId
     * @return \Illuminate\Database\Eloquent\Builder
     */
    public function scopeInRegion($query, $regionId)
    {
        $ids = $this->regionIdsWithDescendants($regionId);

        return $query->whereIn($this->getTable().'.gazetteer_region_id', $ids);
    }

    /**
     * $regionId plus every descendant region id, breadth-first.
     *
     * Bounded by MAX_REGION_DEPTH hops. Returns an empty array for a bad $regionId so
     * scopeInRegion() then matches nothing rather than everything.
     *
     * @param  int|string|null  $regionId
     * @return array<int>
     */
    public function regionIdsWithDescendants($regionId)
    {
        if (! is_numeric($regionId) || (int) $regionId <= 0) {
            return [];
        }

        $region = new GazetteerRegion;

        $frontier = [(int) $regionId];
        $seen = $frontier;
        $depth = 0;

        while ($frontier && $depth < self::MAX_REGION_DEPTH) {
            $children = $region->newQuery()
                ->whereIn('parent_id', $frontier)
                ->pluck('id')
                ->all();

            // array_diff also drops ids already seen, so a parent_id cycle cannot make
            // the frontier grow without bound even before the depth cap is reached.
            $frontier = array_values(array_diff($children, $seen));
            $seen = array_merge($seen, $frontier);
            $depth++;
        }

        return array_values($seen);
    }

    // Helper methods
    public function isLikedBy(User $user)
    {
        return $this->likes()->where('user_id', $user->id)->exists();
    }

    public function isBookmarkedBy(User $user)
    {
        return $this->bookmarks()->where('user_id', $user->id)->exists();
    }

    public function isViewedBy(User $user)
    {
        return $this->views()->where('user_id', $user->id)->exists();
    }

    public function isReclippedBy(User $user)
    {
        return $this->reclips()->where('user_id', $user->id)->exists();
    }

    public function isFollowingAuthor(User $user)
    {
        return $this->user->followers()->where('follower_id', $user->id)->exists();
    }

    /** Whether the post author follows the given viewer (for mutual follow / DM icon). Only accepted follows count. */
    public function authorFollowsViewer(User $user)
    {
        return DB::table('user_follows')
            ->where('follower_id', $this->user_id)
            ->where('following_id', $user->id)
            ->where('status', 'accepted')
            ->exists();
    }

    // Notifications relationship
    public function notifications()
    {
        return $this->hasMany(Notification::class);
    }

    // Stories relationship (posts that were shared as stories)
    public function sharedAsStories()
    {
        return $this->hasMany(Story::class, 'shared_from_post_id');
    }

    // Collections relationships
    public function collections()
    {
        return $this->belongsToMany(Collection::class, 'collection_posts', 'post_id', 'collection_id')
            ->withTimestamps()
            ->orderBy('collection_posts.created_at', 'desc');
    }

    // Render job relationship
    public function renderJob()
    {
        return $this->belongsTo(RenderJob::class, 'render_job_id');
    }

    // Helper method to check if post is in a collection
    public function isInCollection(Collection $collection)
    {
        return $this->collections()->where('collection_id', $collection->id)->exists();
    }
}
