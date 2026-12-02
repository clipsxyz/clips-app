<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

    protected $keyType = 'string';
    public $incrementing = false;

    protected static function booted(): void
    {
        static::creating(function (User $model) {
            if (empty($model->id)) {
                $model->id = (string) Str::uuid();
            }
        });
    }

    protected $fillable = [
        'username',
        'email',
        'phone_number',
        'facebook_id',
        'firebase_uid',
        'password',
        'display_name',
        'handle',
        'bio',
        'places_traveled',
        'favourite_places',
        'interests',
        'country_flag',
        'avatar_url',
        'profile_background_url',
        'social_links', // JSON field for social media links
        'location_local',
        'location_regional',
        'location_national',
        'location_iso2',
        'account_type',
        'is_verified',
        'is_private',
        'profile_views_enabled',
        'allow_comments',
        'comment_audience',
        'followers_count',
        'following_count',
        'posts_count',
        'last_active_at',
        'email_digest_enabled',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected $casts = [
        'email_verified_at' => 'datetime',
        'last_active_at' => 'datetime',
        'phone_verified_at' => 'datetime',
        'deleted_at' => 'datetime',
        'password' => 'hashed',
        'is_verified' => 'boolean',
        'is_private' => 'boolean',
        'profile_views_enabled' => 'boolean',
        'allow_comments' => 'boolean',
        'email_digest_enabled' => 'boolean',
        'followers_count' => 'integer',
        'following_count' => 'integer',
        'posts_count' => 'integer',
        'social_links' => 'array', // Cast JSON to array
        'places_traveled' => 'array',
        'favourite_places' => 'array',
        'interests' => 'array',
    ];

    // Relationships
    public function profileViewsReceived()
    {
        return $this->hasMany(ProfileView::class, 'viewed_user_id');
    }

    public function profileViewsGiven()
    {
        return $this->hasMany(ProfileView::class, 'viewer_id');
    }

    public function posts()
    {
        return $this->hasMany(Post::class);
    }

    public function comments()
    {
        return $this->hasMany(Comment::class);
    }

    public function followers()
    {
        return $this->belongsToMany(User::class, 'user_follows', 'following_id', 'follower_id')
                    ->wherePivot('status', 'accepted')
                    ->withTimestamps();
    }

    public function following()
    {
        return $this->belongsToMany(User::class, 'user_follows', 'follower_id', 'following_id')
                    ->wherePivot('status', 'accepted')
                    ->withTimestamps();
    }

    public function followRequests()
    {
        return $this->belongsToMany(User::class, 'user_follows', 'following_id', 'follower_id')
                    ->wherePivot('status', 'pending')
                    ->withTimestamps();
    }

    public function pendingFollowRequests()
    {
        return $this->belongsToMany(User::class, 'user_follows', 'follower_id', 'following_id')
                    ->wherePivot('status', 'pending')
                    ->withTimestamps();
    }

    public function postLikes()
    {
        return $this->belongsToMany(Post::class, 'post_likes')
                    ->withTimestamps();
    }

    public function commentLikes()
    {
        return $this->belongsToMany(Comment::class, 'comment_likes')
                    ->withTimestamps();
    }

    public function bookmarks()
    {
        return $this->belongsToMany(Post::class, 'post_bookmarks')
                    ->withTimestamps();
    }

    public function shares()
    {
        return $this->belongsToMany(Post::class, 'post_shares')
                    ->withTimestamps();
    }

    public function views()
    {
        return $this->belongsToMany(Post::class, 'post_views')
                    ->withTimestamps();
    }

    public function reclips()
    {
        return $this->belongsToMany(Post::class, 'post_reclips')
                    ->withPivot('user_handle')
                    ->withTimestamps();
    }

    // Helper methods
    public function isFollowing(User $user)
    {
        return $this->following()->where('following_id', $user->id)->exists();
    }

    public function hasPendingFollowRequest(User $user)
    {
        return DB::table('user_follows')
            ->where('follower_id', $this->id)
            ->where('following_id', $user->id)
            ->where('status', 'pending')
            ->exists();
    }

    /**
     * Recompute follower/following counts from the follow graph.
     *
     * Count columns are maintained by increment/decrement at each follow call site, so they can
     * drift (double-increment on retry, missed decrement, direct DB writes). This self-heals them
     * from the single source of truth (`user_follows` with status = accepted).
     *
     * @param  bool  $force  When true, write the recomputed values back if they differ from the
     *                        stored columns (used by /api/auth/me). When false, return the live
     *                        counts without touching the row (used by read-only endpoints).
     * @return array{followers: int, following: int}
     */
    public function syncLiveAudienceCounts(bool $force = false): array
    {
        $followers = (int) $this->followers()->count();
        $following = (int) $this->following()->count();

        if ($force
            && ((int) $this->followers_count !== $followers
                || (int) $this->following_count !== $following)) {
            $this->forceFill([
                'followers_count' => $followers,
                'following_count' => $following,
            ])->saveQuietly();
        }

        return [
            'followers' => $followers,
            'following' => $following,
        ];
    }

    /**
     * Public auth / profile JSON. Registration never seeds a layout flag — every
     * account advertises the modern grid passport, and leftover legacy keys are dropped.
     *
     * @return array<string, mixed>
     */
    public function toApiArray(): array
    {
        $data = $this->makeHidden(['password', 'remember_token'])->toArray();
        unset(
            $data['password'],
            $data['remember_token'],
            $data['profile_layout'],
            $data['is_legacy'],
            $data['onboarding_step'],
            $data['onboarding_version']
        );
        $data['passport_layout'] = 'grid';

        return $data;
    }

    public function canViewProfile(User $viewer)
    {
        // Users can always view their own profile
        if ($this->id === $viewer->id) {
            return true;
        }

        // If profile is not private, anyone can view
        if (!$this->is_private) {
            return true;
        }

        // If profile is private, only accepted followers can view
        return $this->followers()->where('users.id', $viewer->id)->exists();
    }

    public function canSendMessage(User $sender)
    {
        // Users can always message themselves (though this shouldn't happen)
        if ($this->id === $sender->id) {
            return true;
        }

        // If profile is not private, anyone can message
        if (!$this->is_private) {
            return true;
        }

        // If profile is private, only accepted followers can message
        return $this->followers()->where('users.id', $sender->id)->exists();
    }

    /**
     * Resolve a user by handle (optional leading @, case-insensitive).
     */
    public static function findByHandle(?string $raw): ?self
    {
        $raw = trim((string) $raw);
        if ($raw === '') {
            return null;
        }

        $withoutAt = ltrim($raw, '@');
        $withAt = '@'.$withoutAt;
        $candidates = array_values(array_unique(array_filter([$raw, $withoutAt, $withAt])));

        foreach ($candidates as $handle) {
            $user = static::whereRaw('LOWER(handle) = ?', [mb_strtolower($handle)])->first();
            if ($user) {
                return $user;
            }
        }

        return null;
    }

    public function hasLikedPost(Post $post)
    {
        return $this->postLikes()->where('post_id', $post->id)->exists();
    }

    public function hasLikedComment(Comment $comment)
    {
        return $this->commentLikes()->where('comment_id', $comment->id)->exists();
    }

    public function hasBookmarked(Post $post)
    {
        return $this->bookmarks()->where('post_id', $post->id)->exists();
    }

    public function hasViewed(Post $post)
    {
        return $this->views()->where('post_id', $post->id)->exists();
    }

    public function hasReclipped(Post $post)
    {
        return $this->reclips()->where('post_id', $post->id)->exists();
    }

    // Notifications relationships
    public function notifications()
    {
        return $this->hasMany(Notification::class);
    }

    public function unreadNotifications()
    {
        return $this->hasMany(Notification::class)->where('read', false);
    }

    // Messages relationships
    public function sentMessages()
    {
        return $this->hasMany(Message::class, 'sender_handle', 'handle');
    }

    public function receivedMessages()
    {
        return $this->hasMany(Message::class, 'recipient_handle', 'handle');
    }

    public function conversations()
    {
        // Get all unique conversation IDs involving this user
        $conversationIds = Message::where('sender_handle', $this->handle)
            ->orWhere('recipient_handle', $this->handle)
            ->distinct()
            ->pluck('conversation_id');

        return Message::whereIn('conversation_id', $conversationIds)
            ->orderBy('created_at', 'desc');
    }

    // Stories relationships
    public function stories()
    {
        return $this->hasMany(Story::class);
    }

    public function activeStories()
    {
        return $this->hasMany(Story::class)->where('expires_at', '>', now());
    }

    public function storyViews()
    {
        return $this->hasMany(StoryView::class);
    }

    public function storyReactions()
    {
        return $this->hasMany(StoryReaction::class);
    }

    public function storyReplies()
    {
        return $this->hasMany(StoryReply::class);
    }

    // Collections relationships
    public function collections()
    {
        return $this->hasMany(Collection::class);
    }

    public function publicCollections()
    {
        return $this->hasMany(Collection::class)->where('is_private', false);
    }

    public function privateCollections()
    {
        return $this->hasMany(Collection::class)->where('is_private', true);
    }

    // Tagged in posts relationship (many-to-many)
    public function taggedInPosts()
    {
        return $this->belongsToMany(Post::class, 'post_tagged_users')
                    ->withPivot('user_handle')
                    ->withTimestamps();
    }

    /**
     * Latest device token registered for this account.
     * Stored in fcm_tokens, exposed here so commands can read $user->fcm_token.
     */
    public function getFcmTokenAttribute(): ?string
    {
        $existing = $this->attributes['fcm_token'] ?? null;
        if (is_string($existing) && trim($existing) !== '') {
            return trim($existing);
        }

        $token = DB::table('fcm_tokens')
            ->where('user_id', $this->id)
            ->orderByDesc('updated_at')
            ->value('token');

        $token = is_string($token) ? trim($token) : '';

        return $token !== '' ? $token : null;
    }
}
