<?php

namespace App\Services;

use App\Models\Post;
use App\Models\User;
use App\Models\UserPlacePost;
use App\Support\PublicMediaUrl;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class UserPlacePostService
{
    public const LIST_TRAVELED = 'traveled';

    public const LIST_FAVOURITES = 'favourites';

    public function tablesReady(): bool
    {
        return Schema::hasTable('user_place_posts');
    }

    public function placeNameFromPost(Post $post): ?string
    {
        foreach (['location_label', 'venue', 'landmark', 'location_local'] as $field) {
            $value = trim((string) ($post->{$field} ?? ''));
            if ($value !== '' && strcasecmp($value, 'unknown') !== 0) {
                return $value;
            }
        }

        return null;
    }

    /**
     * @return array{saved: bool, list: string|null, place_name: string|null, thumbnail_url: string|null, video_url: string|null, media_type: string|null}
     */
    public function statusForPost(User $user, Post $post): array
    {
        if (! $this->tablesReady()) {
            return $this->emptyStatus();
        }

        $row = UserPlacePost::query()
            ->where('user_id', $user->id)
            ->where('post_id', $post->id)
            ->first();

        if (! $row) {
            return $this->emptyStatus();
        }

        return [
            'saved' => true,
            'list' => $row->list,
            'place_name' => $row->place_name,
            'thumbnail_url' => $this->thumbnailForPost($post),
            'video_url' => $this->videoUrlForPost($post),
            'media_type' => $this->mediaTypeForPost($post),
        ];
    }

    /**
     * Save, move, or unsave a post on the owner's Places lists.
     *
     * Tapping the same list again removes the link. The place name stays on
     * the profile list so existing Places entries are preserved.
     *
     * @return array<string, mixed>
     */
    public function toggle(User $user, Post $post, string $list): array
    {
        $list = $list === self::LIST_FAVOURITES ? self::LIST_FAVOURITES : self::LIST_TRAVELED;
        $placeName = $this->placeNameFromPost($post);
        if ($placeName === null) {
            throw new \InvalidArgumentException('This post has no location.');
        }

        return DB::transaction(function () use ($user, $post, $list, $placeName) {
            $existing = UserPlacePost::query()
                ->where('user_id', $user->id)
                ->where('post_id', $post->id)
                ->first();

            if ($existing && $existing->list === $list) {
                $existing->delete();

                return $this->payload($user->fresh(), $post, false, null, $placeName);
            }

            $canonical = $this->ensurePlaceOnList($user, $list, $placeName);

            UserPlacePost::query()
                ->where('user_id', $user->id)
                ->where('post_id', $post->id)
                ->delete();

            UserPlacePost::query()
                ->where('user_id', $user->id)
                ->where('list', $list)
                ->where('place_name', $canonical)
                ->delete();

            UserPlacePost::query()->create([
                'user_id' => $user->id,
                'post_id' => $post->id,
                'list' => $list,
                'place_name' => $canonical,
                'place_id' => $post->place_id ?: null,
            ]);

            return $this->payload($user->fresh(), $post, true, $list, $canonical);
        });
    }

    /**
     * @return array{traveled: array<string, array{post_id: string, thumbnail_url: string|null, video_url: string|null, media_type: string|null, saved_at: string|null}>, favourites: array<string, array{post_id: string, thumbnail_url: string|null, video_url: string|null, media_type: string|null, saved_at: string|null}>}
     */
    public function coversForUser(User $user): array
    {
        $empty = ['traveled' => [], 'favourites' => []];
        if (! $this->tablesReady()) {
            return $empty;
        }

        $traveled = $this->normalizedPlaceList($user->places_traveled);
        $favourites = $this->normalizedPlaceList($user->favourite_places);
        $rows = UserPlacePost::query()
            ->where('user_id', $user->id)
            ->orderByDesc('updated_at')
            ->get();

        if ($rows->isEmpty()) {
            return $empty;
        }

        $posts = Post::query()
            ->whereIn('id', $rows->pluck('post_id')->all())
            ->get()
            ->keyBy('id');

        $covers = $empty;
        foreach ($rows as $row) {
            $list = $row->list === self::LIST_FAVOURITES ? self::LIST_FAVOURITES : self::LIST_TRAVELED;
            $allowed = $list === self::LIST_FAVOURITES ? $favourites : $traveled;
            if (! $this->listContainsPlace($allowed, (string) $row->place_name)) {
                continue;
            }
            $post = $posts->get($row->post_id);
            if (! $post instanceof Post) {
                continue;
            }
            $covers[$list][$row->place_name] = [
                'post_id' => (string) $row->post_id,
                'thumbnail_url' => $this->thumbnailForPost($post),
                'video_url' => $this->videoUrlForPost($post),
                'media_type' => $this->mediaTypeForPost($post),
                'saved_at' => optional($row->updated_at)?->toIso8601String(),
            ];
        }

        return $covers;
    }

    public function attachCovers(array $userData, User $user): array
    {
        $userData['place_covers'] = $this->coversForUser($user);

        return $userData;
    }

    private function ensurePlaceOnList(User $user, string $list, string $placeName): string
    {
        $field = $list === self::LIST_FAVOURITES ? 'favourite_places' : 'places_traveled';
        $places = $this->normalizedPlaceList($user->{$field});
        $canonical = $placeName;
        $found = false;
        $rest = [];
        foreach ($places as $existing) {
            if (strcasecmp($existing, $placeName) === 0) {
                $canonical = $existing;
                $found = true;
                continue;
            }
            $rest[] = $existing;
        }
        if (! $found && count($places) >= 80) {
            throw new \InvalidArgumentException('Places list is full.');
        }
        array_unshift($rest, $canonical);
        $user->{$field} = $rest;
        $user->save();

        return $canonical;
    }

    /**
     * @param  mixed  $raw
     * @return list<string>
     */
    private function normalizedPlaceList($raw): array
    {
        if (! is_array($raw)) {
            return [];
        }
        $out = [];
        foreach ($raw as $item) {
            if (! is_string($item)) {
                continue;
            }
            $name = trim($item);
            if ($name !== '') {
                $out[] = $name;
            }
        }

        return $out;
    }

    /**
     * @param  list<string>  $places
     */
    private function listContainsPlace(array $places, string $placeName): bool
    {
        foreach ($places as $existing) {
            if (strcasecmp($existing, $placeName) === 0) {
                return true;
            }
        }

        return false;
    }

    private function thumbnailForPost(Post $post): ?string
    {
        $raw = $post->resolvedThumbnailUrl();

        return PublicMediaUrl::forClient(is_string($raw) ? $raw : null);
    }

    private function videoUrlForPost(Post $post): ?string
    {
        $candidates = [];
        if (is_string($post->final_video_url) && trim($post->final_video_url) !== '') {
            $candidates[] = $post->final_video_url;
        }
        if ($post->media_type === 'video' && is_string($post->media_url) && trim($post->media_url) !== '') {
            $candidates[] = $post->media_url;
        }
        $items = is_array($post->media_items) ? $post->media_items : [];
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            $url = $item['url'] ?? $item['video_url'] ?? $item['videoUrl'] ?? '';
            $type = (string) ($item['type'] ?? '');
            if (! is_string($url) || trim($url) === '') {
                continue;
            }
            if ($type === 'video' || preg_match('/\.(mp4|webm|mov|m4v)(\?|#|$)/i', $url) === 1) {
                $candidates[] = $url;
                break;
            }
        }
        foreach ($candidates as $raw) {
            $url = PublicMediaUrl::forClient($raw);
            if (is_string($url) && $url !== '') {
                return $url;
            }
        }

        return null;
    }

    private function mediaTypeForPost(Post $post): ?string
    {
        if ($this->videoUrlForPost($post)) {
            return 'video';
        }
        $type = trim((string) ($post->media_type ?? ''));

        return $type !== '' ? $type : null;
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(User $user, Post $post, bool $saved, ?string $list, string $placeName): array
    {
        return [
            'saved' => $saved,
            'list' => $saved ? $list : null,
            'place_name' => $placeName,
            'thumbnail_url' => $this->thumbnailForPost($post),
            'video_url' => $this->videoUrlForPost($post),
            'media_type' => $this->mediaTypeForPost($post),
            'places_traveled' => $this->normalizedPlaceList($user->places_traveled),
            'favourite_places' => $this->normalizedPlaceList($user->favourite_places),
            'place_covers' => $this->coversForUser($user),
        ];
    }

    /**
     * @return array{saved: bool, list: null, place_name: null, thumbnail_url: null, video_url: null, media_type: null}
     */
    private function emptyStatus(): array
    {
        return [
            'saved' => false,
            'list' => null,
            'place_name' => null,
            'thumbnail_url' => null,
            'video_url' => null,
            'media_type' => null,
        ];
    }
}
