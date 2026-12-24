<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\FirebaseIdTokenVerifier;
use App\Services\InteractionPushService;
use App\Support\LocationHierarchy;
use App\Support\PublicMediaUrl;
use Laravel\Sanctum\PersonalAccessToken;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    /**
     * Public signup pre-check so email / username conflicts surface on the right step.
     * GET /api/auth/check-availability?email=&username=
     */
    public function checkAvailability(Request $request): JsonResponse
    {
        $email = strtolower(trim((string) $request->query('email', '')));
        $username = trim((string) $request->query('username', ''));

        if ($email === '' && $username === '') {
            return response()->json([
                'errors' => ['query' => ['Provide email and/or username to check.']],
            ], 400);
        }

        $emailTaken = false;
        $usernameTaken = false;

        if ($email !== '') {
            if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
                return response()->json([
                    'available' => false,
                    'email_taken' => false,
                    'username_taken' => false,
                    'errors' => ['email' => ['Enter a valid email address.']],
                ], 400);
            }
            $emailTaken = User::query()
                ->whereRaw('LOWER(email) = ?', [$email])
                ->exists();
        }

        if ($username !== '') {
            if (! preg_match('/^[a-zA-Z0-9_]{3,50}$/', $username)) {
                return response()->json([
                    'available' => false,
                    'email_taken' => $emailTaken,
                    'username_taken' => false,
                    'errors' => ['username' => ['Username must be 3–50 characters (letters, numbers, underscore).']],
                ], 400);
            }
            $usernameTaken = User::query()
                ->whereRaw('LOWER(username) = ?', [strtolower($username)])
                ->exists();
        }

        return response()->json([
            'available' => ! $emailTaken && ! $usernameTaken,
            'email_taken' => $emailTaken,
            'username_taken' => $usernameTaken,
        ]);
    }

    /**
     * Register new user
     */
    public function register(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'username' => 'required|string|min:3|max:50|unique:users,username|regex:/^[a-zA-Z0-9_]+$/',
            'email' => 'required|email|unique:users,email',
            'password' => ['required', 'confirmed', Password::min(6)],
            'displayName' => 'required|string|min:1|max:100',
            'handle' => 'required|string|min:3|max:100|unique:users,handle|regex:/^[a-zA-Z0-9@]+$/',
            'locationLocal' => 'nullable|string|max:100',
            'locationRegional' => 'nullable|string|max:100',
            'locationNational' => 'nullable|string|max:100',
            'accountType' => 'nullable|in:personal,creator,business,general',
            'account_type' => 'nullable|in:personal,creator,business,general',
            'isBusiness' => 'nullable|boolean',
            'is_business' => 'nullable|boolean',
            'businessAddress' => 'nullable|string|max:500',
            'business_address' => 'nullable|string|max:500',
            'latitude' => 'nullable|numeric|between:-90,90',
            'longitude' => 'nullable|numeric|between:-180,180',
            'avatar_url' => 'nullable|string|max:500',
            'avatarUrl' => 'nullable|string|max:500',
            'invite' => 'nullable|string|max:100',
            'inviteHandle' => 'nullable|string|max:100',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $normalizedLocations = LocationHierarchy::normalizeLocation(
            $this->nullableTrimmedString($request->input('locationLocal')),
            $this->nullableTrimmedString($request->input('locationRegional')),
            $this->nullableTrimmedString($request->input('locationNational')),
            $this->nullableTrimmedString($request->input('locationIso2') ?? $request->input('location_iso2'))
        );
        $locationLocal = $normalizedLocations['local'];
        $locationRegional = $normalizedLocations['regional'];
        $locationNational = $normalizedLocations['national'];
        $locationIso2 = $normalizedLocations['iso2'];
        $avatarUrl = $this->nullablePublicAvatarUrl(
            $request->input('avatar_url') ?? $request->input('avatarUrl')
        );

        $inviter = $this->resolveInviter(
            (string) ($request->input('invite') ?: $request->input('inviteHandle') ?: '')
        );

        $businessFields = $this->businessAddressAttributes($request, $this->requestIsBusinessAccount($request));
        $accountType = $this->requestAccountType($request);

        $user = DB::transaction(function () use ($request, $locationLocal, $locationRegional, $locationNational, $locationIso2, $avatarUrl, $inviter, $businessFields, $accountType) {
            $attributes = [
                'username' => $request->username,
                'email' => strtolower(trim((string) $request->email)),
                // Hashed cast on User hashes once — do not Hash::make here.
                'password' => $request->password,
                'display_name' => $request->displayName,
                'handle' => $request->handle,
                'location_local' => $locationLocal,
                'location_regional' => $locationRegional,
                'location_national' => $locationNational,
                'avatar_url' => $avatarUrl,
                ...$businessFields,
            ];
            if (Schema::hasColumn('users', 'location_iso2')) {
                $attributes['location_iso2'] = $locationIso2;
            }
            if ($inviter && Schema::hasColumn('users', 'invited_by_user_id')) {
                $attributes['invited_by_user_id'] = $inviter->id;
            }
            if ($accountType !== null && Schema::hasColumn('users', 'account_type')) {
                $attributes['account_type'] = $accountType;
            }

            $user = User::create($attributes);

            if ($inviter) {
                $this->followInviterOnSignup($user, $inviter);
            }

            return $user;
        });

        // Generate token
        $token = $user->createToken('auth-token')->plainTextToken;

        return response()->json([
            'user' => $user->toApiArray(),
            'token' => $token
        ], 201);
    }

    /**
     * Login user
     */
    public function login(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'email' => 'required|string',
            'password' => 'required|string'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = $this->findUserByLoginIdentifier((string) $request->email);

        if (!$user || !Hash::check($request->password, $user->password)) {
            return response()->json(['error' => 'Invalid credentials'], 401);
        }

        $user->forceFill(['last_active_at' => now()])->saveQuietly();

        // Generate token
        $token = $user->createToken('auth-token')->plainTextToken;

        return response()->json([
            'user' => $user->toApiArray(),
            'token' => $token
        ]);
    }

    /**
     * Local-only: set a new password for an existing account and return a login token.
     * Used by the native Forgot password sheet while developing against this Mac.
     */
    public function resetPasswordLocal(Request $request): JsonResponse
    {
        if (! app()->environment(['local', 'testing'])) {
            return response()->json(['error' => 'Not available'], 404);
        }

        $validator = Validator::make($request->all(), [
            'email' => 'required|string',
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = $this->findUserByLoginIdentifier((string) $request->email);
        if (! $user) {
            return response()->json(['error' => 'No account found for that email or handle'], 404);
        }

        $user->password = $request->password;
        $user->save();

        $user->forceFill(['last_active_at' => now()])->saveQuietly();
        $token = $user->createToken('auth-token')->plainTextToken;

        return response()->json([
            'user' => ($user->fresh() ?? $user)->toApiArray(),
            'token' => $token,
        ]);
    }

    /**
     * Start password reset: store a 6-digit code.
     * Without Mailgun/SMTP (`mail.default` log/array) the code is returned as `debug_code`.
     */
    public function forgotPassword(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'email' => 'required|string',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = $this->findUserByLoginIdentifier((string) $request->email);
        if (! $user) {
            return response()->json(['error' => 'No account found for that email or handle'], 404);
        }

        $otpCode = (string) random_int(100000, 999999);
        $expiresAt = now()->addMinutes(10);
        Cache::put('password_otp:user:'.$user->id, [
            'code_hash' => hash('sha256', $otpCode),
            'attempts' => 0,
        ], $expiresAt);

        $mailer = strtolower((string) config('mail.default', 'log'));
        $delivery = in_array($mailer, ['log', 'array', ''], true) ? 'mock' : 'email';

        Log::info('Password reset code issued', [
            'user_id' => $user->id,
            'delivery' => $delivery,
        ]);

        $response = [
            'ok' => true,
            'delivery' => $delivery,
            'expires_in_seconds' => 600,
        ];
        if ($delivery === 'mock') {
            $response['debug_code'] = $otpCode;
        }

        return response()->json($response);
    }

    /**
     * Confirm the reset code and set a new password. Returns a login token.
     */
    public function resetPassword(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'email' => 'required|string',
            'code' => ['required', 'digits:6'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = $this->findUserByLoginIdentifier((string) $request->email);
        if (! $user) {
            return response()->json(['error' => 'No account found for that email or handle'], 404);
        }

        $cacheKey = 'password_otp:user:'.$user->id;
        $payload = Cache::get($cacheKey);
        if (! is_array($payload) || empty($payload['code_hash'])) {
            return response()->json(['error' => 'Code expired. Request a new one.'], 400);
        }

        $attempts = (int) ($payload['attempts'] ?? 0);
        if ($attempts >= 5) {
            Cache::forget($cacheKey);
            return response()->json(['error' => 'Too many attempts. Request a new code.'], 429);
        }

        $incomingHash = hash('sha256', (string) $request->code);
        if (! hash_equals((string) $payload['code_hash'], $incomingHash)) {
            $payload['attempts'] = $attempts + 1;
            Cache::put($cacheKey, $payload, now()->addMinutes(10));
            return response()->json(['error' => 'Incorrect code.'], 400);
        }

        Cache::forget($cacheKey);
        $user->password = $request->password;
        $user->save();
        $user->forceFill(['last_active_at' => now()])->saveQuietly();
        $token = $user->createToken('auth-token')->plainTextToken;

        return response()->json([
            'user' => ($user->fresh() ?? $user)->toApiArray(),
            'token' => $token,
        ]);
    }

    private function findUserByLoginIdentifier(string $raw): ?User
    {
        $identifier = strtolower(trim($raw));
        $identifier = ltrim($identifier, '@');
        if ($identifier === '') {
            return null;
        }

        return User::query()
            ->where(function ($query) use ($identifier) {
                $query->whereRaw('lower(email) = ?', [$identifier])
                    ->orWhereRaw('lower(handle) = ?', [$identifier])
                    ->orWhereRaw('lower(username) = ?', [$identifier]);
            })
            ->first();
    }

    /**
     * Get current user profile
     */
    public function me(Request $request): JsonResponse
    {
        $user = Auth::user();
        if ($user instanceof User) {
            $user->syncLiveAudienceCounts(true);
        }

        if ($user instanceof User) {
            return response()->json(
                app(\App\Services\UserPlacePostService::class)->attachCovers($user->toApiArray(), $user)
            );
        }

        return response()->json($user);
    }

    /**
     * Update the authenticated user's profile (bio, locations, places traveled, social links).
     */
    public function updateProfile(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        if ($request->exists('email')) {
            $request->merge([
                'email' => strtolower(trim((string) $request->input('email', ''))),
            ]);
        }

        $validator = Validator::make($request->all(), [
            'display_name' => 'sometimes|string|min:1|max:100',
            'handle' => [
                'sometimes',
                'string',
                'min:3',
                'max:100',
                'regex:/^[a-zA-Z0-9]+@[a-zA-Z0-9]+$/',
                Rule::unique('users', 'handle')->ignore($user->id),
            ],
            'email' => [
                'sometimes',
                'required',
                'email',
                'max:255',
                Rule::unique('users', 'email')->ignore($user->id),
            ],
            'bio' => 'sometimes|nullable|string|max:5000',
            'places_traveled' => 'sometimes|nullable|array|max:80',
            'places_traveled.*' => 'string|max:200',
            'favourite_places' => 'sometimes|nullable|array|max:80',
            'favourite_places.*' => 'string|max:200',
            'interests' => 'sometimes|nullable|array|max:40',
            'interests.*' => 'string|max:40',
            'country_flag' => 'sometimes|nullable|string|max:32',
            'location_local' => 'sometimes|nullable|string|max:100',
            'location_regional' => 'sometimes|nullable|string|max:100',
            'location_national' => 'sometimes|nullable|string|max:100',
            'location_iso2' => 'sometimes|nullable|string|size:2',
            'accountType' => 'sometimes|nullable|in:personal,creator,business,general',
            'account_type' => 'sometimes|nullable|in:personal,creator,business,general',
            'isBusiness' => 'sometimes|boolean',
            'is_business' => 'sometimes|boolean',
            'businessAddress' => 'sometimes|nullable|string|max:500',
            'business_address' => 'sometimes|nullable|string|max:500',
            'latitude' => 'sometimes|nullable|numeric|between:-90,90',
            'longitude' => 'sometimes|nullable|numeric|between:-180,180',
            'social_links' => 'sometimes|nullable|array',
            'profile_background_url' => 'sometimes|nullable|string|max:65535',
            'avatar_url' => 'sometimes|nullable|string|max:2048',
            'email_digest_enabled' => 'sometimes|boolean',
            'is_private' => 'sometimes|boolean',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $data = $validator->validated();
        $oldHandle = (string) $user->handle;
        $newHandle = array_key_exists('handle', $data) ? (string) $data['handle'] : $oldHandle;
        $handleChanging = $newHandle !== '' && strcasecmp($oldHandle, $newHandle) !== 0;

        $fillable = ['display_name', 'bio', 'places_traveled', 'favourite_places', 'interests', 'country_flag', 'location_local', 'location_regional', 'location_national', 'location_iso2', 'social_links', 'email_digest_enabled', 'is_private'];
        foreach ($fillable as $field) {
            if (array_key_exists($field, $data)) {
                $user->{$field} = $data[$field];
            }
        }
        if (array_key_exists('email', $data)) {
            $nextEmail = (string) $data['email'];
            if (strcasecmp((string) $user->email, $nextEmail) !== 0) {
                $user->email = $nextEmail;
                if (Schema::hasColumn('users', 'email_verified_at')) {
                    $user->email_verified_at = null;
                }
            }
        }
        if (array_key_exists('location_local', $data)
            || array_key_exists('location_regional', $data)
            || array_key_exists('location_national', $data)
            || array_key_exists('location_iso2', $data)) {
            $normalized = LocationHierarchy::normalizeLocation(
                $user->location_local,
                $user->location_regional,
                $user->location_national,
                $user->location_iso2 ?? null
            );
            $user->location_local = $normalized['local'];
            $user->location_regional = $normalized['regional'];
            $user->location_national = $normalized['national'];
            if (Schema::hasColumn('users', 'location_iso2')) {
                $user->location_iso2 = $normalized['iso2'];
            }
        }
        $this->applyBusinessAddressUpdate($user, $request);
        $accountTypeSent = $request->exists('accountType')
            || $request->exists('account_type')
            || $request->exists('isBusiness')
            || $request->exists('is_business');
        if ($accountTypeSent && Schema::hasColumn('users', 'account_type')) {
            $resolvedAccountType = $this->requestAccountType($request);
            if ($resolvedAccountType !== null) {
                $user->account_type = $resolvedAccountType;
                if (Schema::hasColumn('users', 'is_business')) {
                    $user->is_business = $resolvedAccountType === 'business';
                }
            }
        }
        if (array_key_exists('profile_background_url', $data)) {
            $raw = $data['profile_background_url'];
            $user->profile_background_url = ($raw === null || $raw === '') ? null : $raw;
        }
        if (array_key_exists('avatar_url', $data)) {
            $user->avatar_url = $this->nullablePublicAvatarUrl($data['avatar_url']);
        }
        if ($handleChanging) {
            $user->handle = $newHandle;
            if (Schema::hasColumn('users', 'username')) {
                $user->username = $newHandle;
            }
        }

        DB::transaction(function () use ($user, $handleChanging, $oldHandle, $newHandle) {
            $user->save();

            if (! $handleChanging) {
                return;
            }

            // Keep denormalized handle copies in sync so feeds/search stay correct.
            DB::table('posts')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            if (Schema::hasColumn('posts', 'original_user_handle')) {
                DB::table('posts')->where('original_user_handle', $oldHandle)->update(['original_user_handle' => $newHandle]);
            }
            if (Schema::hasTable('comments')) {
                DB::table('comments')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('stories')) {
                DB::table('stories')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
                if (Schema::hasColumn('stories', 'shared_from_user_handle')) {
                    DB::table('stories')->where('shared_from_user_handle', $oldHandle)->update(['shared_from_user_handle' => $newHandle]);
                }
            }
            if (Schema::hasTable('story_reactions')) {
                DB::table('story_reactions')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('story_replies')) {
                DB::table('story_replies')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('post_reclips')) {
                DB::table('post_reclips')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('post_tagged_users')) {
                DB::table('post_tagged_users')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('notifications')) {
                DB::table('notifications')->where('from_handle', $oldHandle)->update(['from_handle' => $newHandle]);
                DB::table('notifications')->where('to_handle', $oldHandle)->update(['to_handle' => $newHandle]);
            }
            if (Schema::hasTable('fcm_tokens')) {
                DB::table('fcm_tokens')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('notification_preferences')) {
                DB::table('notification_preferences')->where('user_handle', $oldHandle)->update(['user_handle' => $newHandle]);
            }
            if (Schema::hasTable('messages')) {
                DB::table('messages')->where('sender_handle', $oldHandle)->update(['sender_handle' => $newHandle]);
                DB::table('messages')->where('recipient_handle', $oldHandle)->update(['recipient_handle' => $newHandle]);
            }
        });

        Cache::put('feed_version', (int) Cache::get('feed_version', 0) + 1);

        // Bust suggested-by-places cache for this user (version bump; works on file/redis drivers)
        $vk = 'user_profile_sig_version:'.$user->id;
        Cache::put($vk, (int) Cache::get($vk, 0) + 1, now()->addDays(365));

        return response()->json(($user->fresh() ?? $user)->toApiArray());
    }

    /**
     * Avatar & Badge Creator — set profile avatar from an uploaded image or public URL.
     * POST /api/auth/profile/avatar
     */
    public function updateAvatar(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'avatar' => 'sometimes|file|image|max:12288',
            'file' => 'sometimes|file|image|max:12288',
            'avatar_url' => 'sometimes|nullable|string|max:2048',
            'avatar_style' => 'sometimes|nullable|string|max:64',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $file = $request->file('avatar') ?: $request->file('file');
        $nextUrl = null;

        if ($file) {
            $ext = strtolower((string) ($file->getClientOriginalExtension() ?: 'jpg'));
            $allowed = ['jpeg', 'jpg', 'png', 'gif', 'webp', 'heic', 'heif'];
            if (! in_array($ext, $allowed, true)) {
                return response()->json([
                    'error' => 'Invalid file type',
                    'message' => 'Avatar must be an image (jpeg, png, gif, webp, heic).',
                ], 400);
            }

            $filename = $user->id.'/'.time().'-'.uniqid('', true).'.'.$ext;
            $disk = config('filesystems.default');
            if ($disk === 'local') {
                $disk = 'public';
            }
            if (! in_array($disk, ['public', 's3', 'local'], true)) {
                $disk = 'public';
            }

            try {
                Storage::disk($disk)->makeDirectory('uploads');
            } catch (\Throwable $e) {
                // Directory may already exist.
            }

            try {
                $path = $file->storeAs('uploads', $filename, $disk);
            } catch (\Throwable $e) {
                Log::error('Avatar upload storeAs failed: '.$e->getMessage(), ['exception' => $e]);

                return response()->json([
                    'error' => 'Upload failed',
                    'message' => 'Could not store avatar image.',
                    'detail' => $e->getMessage(),
                ], 500);
            }

            try {
                $fileUrl = Storage::disk($disk)->url($path);
                if (! str_starts_with($fileUrl, 'http')) {
                    $fileUrl = url($fileUrl);
                }
            } catch (\Throwable $e) {
                $fileUrl = url('/storage/uploads/'.$filename);
            }

            $nextUrl = PublicMediaUrl::forClient($fileUrl) ?: $fileUrl;
        } elseif ($request->exists('avatar_url')) {
            $raw = $request->input('avatar_url');
            if ($raw === null || $raw === '') {
                $nextUrl = null;
            } else {
                $nextUrl = $this->nullablePublicAvatarUrl($raw);
                if ($nextUrl === null) {
                    return response()->json([
                        'error' => 'Invalid avatar URL',
                        'message' => 'Avatar must be a public http(s) URL or preset:<slug>.',
                    ], 400);
                }
            }
        } else {
            return response()->json([
                'error' => 'Avatar required',
                'message' => 'Provide an avatar image file or avatar_url.',
            ], 400);
        }

        $user->avatar_url = $nextUrl;
        $user->save();

        Cache::put('feed_version', (int) Cache::get('feed_version', 0) + 1);
        $vk = 'user_profile_sig_version:'.$user->id;
        Cache::put($vk, (int) Cache::get($vk, 0) + 1, now()->addDays(365));

        return response()->json(($user->fresh() ?? $user)->toApiArray());
    }

    /**
     * Send a 6-digit OTP to a phone number (or return debug code in local/dev fallback).
     */
    public function sendPhoneCode(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'phone' => ['required', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $phone = (string) $request->input('phone');
        $otpCode = (string) random_int(100000, 999999);
        $expiresAt = now()->addMinutes(10);

        $cacheKey = 'phone_otp:user:' . $user->id;
        $cachePayload = [
            'phone' => $phone,
            'code_hash' => hash('sha256', $otpCode),
            'attempts' => 0,
            'expires_at' => $expiresAt->toISOString(),
        ];
        Cache::put($cacheKey, $cachePayload, $expiresAt);

        $twilioSid = (string) config('services.twilio.sid', '');
        $twilioToken = (string) config('services.twilio.token', '');
        $otpChannel = strtolower((string) config('services.twilio.otp_channel', 'whatsapp'));
        if (!in_array($otpChannel, ['whatsapp', 'sms'], true)) {
            $otpChannel = 'whatsapp';
        }
        $twilioFrom = $otpChannel === 'whatsapp'
            ? (string) config('services.twilio.whatsapp_from', '')
            : (string) config('services.twilio.from', '');
        $twilioConfigured = $twilioSid !== '' && $twilioToken !== '' && $twilioFrom !== '';

        $delivery = 'mock';
        if ($twilioConfigured) {
            $to = $otpChannel === 'whatsapp' ? "whatsapp:{$phone}" : $phone;
            $from = $otpChannel === 'whatsapp'
                ? (str_starts_with($twilioFrom, 'whatsapp:') ? $twilioFrom : "whatsapp:{$twilioFrom}")
                : $twilioFrom;
            $res = Http::asForm()
                ->withBasicAuth($twilioSid, $twilioToken)
                ->post("https://api.twilio.com/2010-04-01/Accounts/{$twilioSid}/Messages.json", [
                    'From' => $from,
                    'To' => $to,
                    'Body' => "Your Clips verification code is {$otpCode}",
                ]);

            if ($res->successful()) {
                $delivery = $otpChannel;
            } else {
                Log::warning('Twilio OTP send failed', [
                    'channel' => $otpChannel,
                    'status' => $res->status(),
                    'body' => $res->body(),
                ]);
                if (app()->environment('production')) {
                    return response()->json(['error' => 'Failed to send verification code'], 502);
                }
            }
        }

        $response = [
            'ok' => true,
            'delivery' => $delivery,
            'expires_in_seconds' => 600,
        ];

        if ($delivery === 'mock') {
            $response['debug_code'] = $otpCode;
        }

        return response()->json($response);
    }

    /**
     * Verify the OTP and mark the authenticated user's phone as verified.
     */
    public function verifyPhoneCode(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'phone' => ['required', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
            'code' => ['required', 'digits:6'],
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $phone = (string) $request->input('phone');
        $code = (string) $request->input('code');
        $cacheKey = 'phone_otp:user:' . $user->id;
        $payload = Cache::get($cacheKey);

        if (!is_array($payload) || empty($payload['phone']) || empty($payload['code_hash'])) {
            return response()->json(['error' => 'Verification code expired. Please request a new one.'], 422);
        }

        if ((string) $payload['phone'] !== $phone) {
            return response()->json(['error' => 'Phone number does not match the requested verification.'], 422);
        }

        $attempts = (int) ($payload['attempts'] ?? 0);
        if ($attempts >= 5) {
            Cache::forget($cacheKey);
            return response()->json(['error' => 'Too many incorrect attempts. Please request a new code.'], 429);
        }

        $expectedHash = (string) $payload['code_hash'];
        $givenHash = hash('sha256', $code);
        if (!hash_equals($expectedHash, $givenHash)) {
            $payload['attempts'] = $attempts + 1;
            Cache::put($cacheKey, $payload, now()->addMinutes(10));
            return response()->json(['error' => 'Incorrect verification code.'], 422);
        }

        $user->phone_number = $phone;
        $user->phone_verified_at = now();
        $user->save();
        Cache::forget($cacheKey);

        return response()->json([
            'ok' => true,
            'phone_number' => $user->phone_number,
            'phone_verified_at' => optional($user->phone_verified_at)->toISOString(),
        ]);
    }

    /**
     * Clear the verified phone so the user can add a different number.
     */
    public function removePhone(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $user->phone_number = null;
        $user->phone_verified_at = null;
        $user->save();

        return response()->json([
            'ok' => true,
            'phone_number' => null,
            'phone_verified_at' => null,
        ]);
    }

    /**
     * Save who can comment on this account's posts.
     */
    public function updateUserSettings(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        if (! Schema::hasColumn('users', 'allow_comments') || ! Schema::hasColumn('users', 'comment_audience')) {
            return response()->json(['error' => 'Comment settings are not available yet.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'allow_comments' => 'required|boolean',
            'comment_audience' => 'required|string|in:everyone,followers,nobody',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $allow = $request->boolean('allow_comments');
        $audience = (string) $request->input('comment_audience');
        if (! $allow || $audience === 'nobody') {
            $allow = false;
            $audience = 'nobody';
        }

        $user->allow_comments = $allow;
        $user->comment_audience = $audience;
        $user->save();

        return response()->json([
            'allow_comments' => (bool) $user->allow_comments,
            'comment_audience' => (string) $user->comment_audience,
        ]);
    }

    /**
     * Store a phone number that Firebase has already updated on the signed-in user.
     * The Sanctum bearer identifies the account. The Firebase ID token must carry the same number.
     */
    public function updateUserPhone(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'phone' => ['required_without:phone_number', 'nullable', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
            'phone_number' => ['required_without:phone', 'nullable', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
            'idToken' => 'required|string|min:20',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (! Schema::hasColumn('users', 'firebase_uid')) {
            return response()->json(['error' => 'Phone sign-in is not available yet.'], 503);
        }

        try {
            $verified = app(FirebaseIdTokenVerifier::class)->verify((string) $request->input('idToken'));
        } catch (\Throwable $e) {
            Log::info('Firebase phone token rejected', ['message' => $e->getMessage()]);

            return response()->json(['error' => 'Invalid Firebase token'], 401);
        }

        $phone = (string) ($request->input('phone') ?: $request->input('phone_number'));
        if ($verified['phone_number'] !== $phone) {
            return response()->json(['error' => 'Phone number does not match the verified Firebase account.'], 422);
        }

        $linkedUid = trim((string) ($user->firebase_uid ?? ''));
        if ($linkedUid !== '' && $linkedUid !== $verified['firebase_uid']) {
            return response()->json(['error' => 'This Firebase account does not match your Gazetteer account.'], 409);
        }

        $uid = $verified['firebase_uid'];
        $saved = DB::transaction(fn () => $this->linkFirebasePhone($user, $uid, $phone));
        $fresh = $saved->fresh() ?? $saved;

        return response()->json([
            'ok' => true,
            'phone_number' => $fresh->phone_number,
            'phone_verified_at' => optional($fresh->phone_verified_at)->toISOString(),
        ]);
    }

    /**
     * Exchange a Firebase phone-auth ID token for a Sanctum session.
     * An existing bearer token links the verified phone to that account.
     * Without one, the phone finds or creates the user.
     */
    public function firebase(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'idToken' => 'required|string|min:20',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (! Schema::hasColumn('users', 'firebase_uid')) {
            return response()->json(['error' => 'Phone sign-in is not available yet.'], 503);
        }

        try {
            $verified = app(FirebaseIdTokenVerifier::class)->verify((string) $request->input('idToken'));
        } catch (\Throwable $e) {
            Log::info('Firebase phone token rejected', ['message' => $e->getMessage()]);

            return response()->json(['error' => 'Invalid Firebase token'], 401);
        }

        $uid = $verified['firebase_uid'];
        $phone = $verified['phone_number'];
        $current = $this->userFromBearer($request);

        try {
            $user = DB::transaction(function () use ($uid, $phone, $current) {
                return $current instanceof User
                    ? $this->linkFirebasePhone($current, $uid, $phone)
                    : $this->findOrCreateFirebasePhoneUser($uid, $phone);
            });
        } catch (HttpResponseException $e) {
            throw $e;
        }

        $user->forceFill(['last_active_at' => now()])->saveQuietly();
        $token = $user->createToken('auth-token')->plainTextToken;
        $fresh = $user->fresh() ?? $user;

        return response()->json([
            'user' => $fresh->toApiArray(),
            'token' => $token,
            'plainTextToken' => $token,
            'phone_number' => $fresh->phone_number,
            'phone_verified_at' => optional($fresh->phone_verified_at)->toISOString(),
        ]);
    }

    /**
     * Sync a verified Firebase phone user.
     * Authorization: Bearer <Firebase ID token>
     * Body: { phone }
     * An existing app session in X-Session-Token links the phone onto that account.
     */
    public function verifyFirebasePhone(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'phone' => ['required_without:phone_number', 'nullable', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
            'phone_number' => ['required_without:phone', 'nullable', 'string', 'regex:/^\+[1-9]\d{7,14}$/'],
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (! Schema::hasColumn('users', 'firebase_uid')) {
            return response()->json(['error' => 'Phone sign-in is not available yet.'], 503);
        }

        $idToken = $request->bearerToken();
        if (! is_string($idToken) || strlen($idToken) < 20) {
            return response()->json(['error' => 'Missing Firebase token'], 401);
        }

        try {
            $verified = app(FirebaseIdTokenVerifier::class)->verify($idToken);
        } catch (\Throwable $e) {
            Log::info('Firebase phone token rejected', ['message' => $e->getMessage()]);

            return response()->json(['error' => 'Invalid Firebase token'], 401);
        }

        $phone = (string) ($request->input('phone') ?: $request->input('phone_number'));
        if ($verified['phone_number'] !== $phone) {
            return response()->json(['error' => 'Phone number does not match the verified Firebase account.'], 422);
        }

        $uid = $verified['firebase_uid'];
        $current = $this->userFromSessionHeader($request);

        $user = DB::transaction(function () use ($uid, $phone, $current) {
            return $current instanceof User
                ? $this->linkFirebasePhone($current, $uid, $phone)
                : $this->findOrCreateFirebasePhoneUser($uid, $phone);
        });

        $user->forceFill(['last_active_at' => now()])->saveQuietly();
        $token = $user->createToken('auth-token')->plainTextToken;
        $fresh = $user->fresh() ?? $user;

        return response()->json([
            'user' => $fresh->toApiArray(),
            'token' => $token,
            'plainTextToken' => $token,
            'phone_number' => $fresh->phone_number,
            'phone_verified_at' => optional($fresh->phone_verified_at)->toISOString(),
        ]);
    }

    /**
     * Authenticated password change (current password required).
     */
    public function changePassword(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'current_password' => 'required|string',
            'new_password' => ['required', 'string', Password::min(6), 'different:current_password'],
            'confirm_password' => 'required|string|same:new_password',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $current = (string) $request->input('current_password');
        if (! Hash::check($current, $user->password)) {
            return response()->json(['error' => 'Current password is incorrect'], 422);
        }

        $user->password = (string) $request->input('new_password');
        $user->save();

        return response()->json(['ok' => true]);
    }

    /**
     * Link the authenticated account to a Facebook profile ID.
     */
    public function linkFacebook(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'access_token' => ['required', 'string', 'min:20'],
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        try {
            $profile = $this->fetchFacebookProfile((string) $request->input('access_token'));
        } catch (\Throwable $e) {
            Log::warning('Facebook profile fetch failed', ['error' => $e->getMessage()]);
            return response()->json(['error' => 'Could not verify Facebook account.'], 422);
        }

        $facebookId = (string) ($profile['id'] ?? '');
        if ($facebookId === '') {
            return response()->json(['error' => 'Invalid Facebook account data.'], 422);
        }

        $takenByOther = User::where('facebook_id', $facebookId)->where('id', '!=', $user->id)->exists();
        if ($takenByOther) {
            return response()->json(['error' => 'That Facebook account is already linked to another user.'], 409);
        }

        $user->facebook_id = $facebookId;
        $user->save();

        return response()->json([
            'ok' => true,
            'facebook_id' => $facebookId,
            'facebook_name' => $profile['name'] ?? null,
        ]);
    }

    /**
     * Fetch Facebook friends (who also authorized this app) and match them with app users.
     */
    public function findFacebookFriends(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'access_token' => ['required', 'string', 'min:20'],
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $accessToken = (string) $request->input('access_token');
        $graphVersion = (string) config('services.facebook.graph_version', 'v20.0');

        try {
            $friendsRes = Http::timeout(12)->get("https://graph.facebook.com/{$graphVersion}/me/friends", [
                'access_token' => $accessToken,
                'fields' => 'id,name,picture',
                'limit' => 200,
            ]);
        } catch (\Throwable $e) {
            Log::warning('Facebook friends request failed', ['error' => $e->getMessage()]);
            return response()->json(['error' => 'Could not contact Facebook right now.'], 502);
        }

        if (! $friendsRes->ok()) {
            Log::warning('Facebook friends request non-200', [
                'status' => $friendsRes->status(),
                'body' => $friendsRes->body(),
            ]);
            return response()->json(['error' => 'Facebook friend sync failed.'], 422);
        }

        $friends = $friendsRes->json('data');
        if (!is_array($friends)) {
            $friends = [];
        }

        $friendIds = collect($friends)
            ->map(fn ($f) => is_array($f) ? (string) ($f['id'] ?? '') : '')
            ->filter(fn ($id) => $id !== '')
            ->values();

        if ($friendIds->isEmpty()) {
            return response()->json([
                'ok' => true,
                'matched' => [],
                'facebook_friend_count' => 0,
                'matched_count' => 0,
                'message' => 'No Facebook friends returned. This is expected unless friends also authorized this app.',
            ]);
        }

        $friendMetaById = [];
        foreach ($friends as $friend) {
            if (!is_array($friend) || empty($friend['id'])) continue;
            $friendMetaById[(string) $friend['id']] = [
                'facebook_name' => $friend['name'] ?? null,
                'facebook_picture' => $friend['picture']['data']['url'] ?? null,
            ];
        }

        $matchedUsers = User::query()
            ->whereIn('facebook_id', $friendIds->all())
            ->where('id', '!=', $user->id)
            ->select(['id', 'handle', 'display_name', 'avatar_url', 'facebook_id'])
            ->limit(100)
            ->get()
            ->map(function (User $matched) use ($friendMetaById) {
                $meta = $friendMetaById[(string) $matched->facebook_id] ?? [];
                return [
                    'id' => (string) $matched->id,
                    'handle' => $matched->handle,
                    'display_name' => $matched->display_name,
                    'avatar_url' => $matched->avatar_url,
                    'facebook_id' => $matched->facebook_id,
                    'facebook_name' => $meta['facebook_name'] ?? null,
                    'facebook_picture' => $meta['facebook_picture'] ?? null,
                ];
            })
            ->values();

        return response()->json([
            'ok' => true,
            'matched' => $matchedUsers,
            'facebook_friend_count' => $friendIds->count(),
            'matched_count' => $matchedUsers->count(),
        ]);
    }

    /**
     * Match phone contacts against users with verified phone numbers.
     */
    public function matchContacts(Request $request): JsonResponse
    {
        $user = Auth::user();
        if (! $user instanceof User) {
            return response()->json(['error' => 'Unauthorized'], 401);
        }

        $validator = Validator::make($request->all(), [
            'phones' => ['required', 'array', 'min:1', 'max:500'],
            'phones.*' => ['required', 'string', 'max:40'],
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $candidates = collect((array) $request->input('phones', []))
            ->flatMap(fn ($p) => $this->phoneMatchCandidates((string) $p))
            ->unique()
            ->values();

        $suffixes = collect((array) $request->input('phones', []))
            ->map(fn ($p) => $this->phoneDigits((string) $p))
            ->filter()
            ->map(fn ($digits) => substr((string) $digits, -8))
            ->filter(fn ($suffix) => is_string($suffix) && strlen($suffix) === 8)
            ->unique()
            ->values();

        if ($candidates->isEmpty() && $suffixes->isEmpty()) {
            return response()->json([
                'ok' => true,
                'matched' => [],
                'submitted_count' => 0,
                'matched_count' => 0,
            ]);
        }

        $matchedUsers = User::query()
            ->whereNotNull('phone_number')
            ->where('phone_number', '!=', '')
            ->where('id', '!=', $user->id)
            ->where(function ($query) use ($candidates, $suffixes) {
                if ($candidates->isNotEmpty()) {
                    $query->whereIn('phone_number', $candidates->all());
                }
                foreach ($suffixes as $suffix) {
                    $query->orWhere('phone_number', 'like', '%' . $suffix);
                }
            })
            ->select(['id', 'handle', 'display_name', 'avatar_url', 'phone_number'])
            ->limit(200)
            ->get()
            ->unique('id')
            ->map(fn (User $matched) => [
                'id' => (string) $matched->id,
                'handle' => $matched->handle,
                'display_name' => $matched->display_name,
                'avatar_url' => $matched->avatar_url,
                'phone_number' => $matched->phone_number,
            ])
            ->values();

        return response()->json([
            'ok' => true,
            'matched' => $matchedUsers,
            'submitted_count' => $candidates->count(),
            'matched_count' => $matchedUsers->count(),
        ]);
    }

    private function fetchFacebookProfile(string $accessToken): array
    {
        $graphVersion = (string) config('services.facebook.graph_version', 'v20.0');
        $res = Http::timeout(10)->get("https://graph.facebook.com/{$graphVersion}/me", [
            'access_token' => $accessToken,
            'fields' => 'id,name,picture',
        ]);
        if (! $res->ok()) {
            throw new \RuntimeException('facebook_profile_request_failed');
        }
        $payload = $res->json();
        return is_array($payload) ? $payload : [];
    }

    private function resolveInviter(string $raw): ?User
    {
        $handle = ltrim(trim($raw), '@');
        if ($handle === '') {
            return null;
        }

        return User::query()
            ->where('handle', $handle)
            ->orWhere('handle', '@' . $handle)
            ->orWhereRaw('LOWER(handle) = ?', [strtolower($handle)])
            ->orWhereRaw('LOWER(handle) = ?', ['@' . strtolower($handle)])
            ->first();
    }

    private function followInviterOnSignup(User $user, User $inviter): void
    {
        if ($user->id === $inviter->id) {
            return;
        }

        $exists = DB::table('user_follows')
            ->where('follower_id', $user->id)
            ->where('following_id', $inviter->id)
            ->exists();
        if ($exists) {
            return;
        }

        $status = $inviter->is_private ? 'pending' : 'accepted';
        DB::table('user_follows')->insert([
            'follower_id' => $user->id,
            'following_id' => $inviter->id,
            'status' => $status,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        if ($status === 'accepted') {
            $user->increment('following_count');
            $inviter->increment('followers_count');
        }

        try {
            $push = new InteractionPushService();
            if ($status === 'accepted') {
                $push->notifyFollow($user, $inviter);
            } else {
                $push->notifyFollowRequest($user, $inviter);
            }
        } catch (\Throwable $e) {
            Log::debug('invite follow notify skipped: ' . $e->getMessage());
        }
    }

    private function phoneDigits(string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', trim($raw));
        if (! is_string($digits) || strlen($digits) < 8 || strlen($digits) > 15) {
            return null;
        }

        return $digits;
    }

    /** @return list<string> */
    private function phoneMatchCandidates(string $raw): array
    {
        $digits = $this->phoneDigits($raw);
        if ($digits === null) {
            return [];
        }

        $out = ['+' . $digits, $digits];
        if (str_starts_with($digits, '0') && strlen($digits) >= 9) {
            $national = substr($digits, 1);
            $out[] = '+353' . $national;
            $out[] = '353' . $national;
        }

        return array_values(array_unique($out));
    }

    private function requestAccountType(Request $request): ?string
    {
        $type = strtolower(trim((string) ($request->input('accountType') ?? $request->input('account_type') ?? '')));
        if ($type === 'business' || $type === 'general') {
            return $type;
        }
        if ($type === 'personal' || $type === 'creator') {
            return 'personal';
        }
        if ($request->boolean('isBusiness') || $request->boolean('is_business')) {
            return 'business';
        }
        if (
            $request->exists('accountType')
            || $request->exists('account_type')
            || $request->exists('isBusiness')
            || $request->exists('is_business')
        ) {
            return 'personal';
        }

        return null;
    }

    private function requestIsBusinessAccount(Request $request): bool
    {
        return $this->requestAccountType($request) === 'business';
    }

    private function nullableCoord(mixed $value): ?float
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (! is_numeric($value)) {
            return null;
        }

        return (float) $value;
    }

    /**
     * @return array<string, mixed>
     */
    private function businessAddressAttributes(Request $request, bool $isBusiness): array
    {
        if (! Schema::hasColumn('users', 'business_address')) {
            return [];
        }

        if (! $isBusiness) {
            return [
                'business_address' => null,
                'latitude' => null,
                'longitude' => null,
            ];
        }

        return [
            'business_address' => $this->nullableTrimmedString(
                $request->input('business_address') ?? $request->input('businessAddress')
            ),
            'latitude' => $this->nullableCoord($request->input('latitude')),
            'longitude' => $this->nullableCoord($request->input('longitude')),
        ];
    }

    private function applyBusinessAddressUpdate(User $user, Request $request): void
    {
        if (! Schema::hasColumn('users', 'business_address')) {
            return;
        }

        $accountTypeSent = $request->exists('accountType')
            || $request->exists('account_type')
            || $request->exists('isBusiness')
            || $request->exists('is_business');
        $addressSent = $request->exists('business_address')
            || $request->exists('businessAddress')
            || $request->exists('latitude')
            || $request->exists('longitude');

        if ($accountTypeSent && ! $this->requestIsBusinessAccount($request)) {
            $user->business_address = null;
            $user->latitude = null;
            $user->longitude = null;

            return;
        }

        if (! $addressSent) {
            return;
        }

        $payload = $this->businessAddressAttributes($request, true);
        if ($request->exists('business_address') || $request->exists('businessAddress')) {
            $user->business_address = $payload['business_address'];
        }
        if ($request->exists('latitude')) {
            $user->latitude = $payload['latitude'];
        }
        if ($request->exists('longitude')) {
            $user->longitude = $payload['longitude'];
        }
    }

    private function nullableTrimmedString(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $trimmed = trim($value);

        return $trimmed === '' ? null : $trimmed;
    }

    /**
     * Hosted avatar URL or bundled preset id — never persist data:/file:/content: URIs
     * (column is 500 chars). Presets match ^preset:[a-z0-9_-]+$ (e.g. preset:plush_bear_1).
     */
    private function nullablePublicAvatarUrl(mixed $value): ?string
    {
        $trimmed = $this->nullableTrimmedString($value);
        if ($trimmed === null) {
            return null;
        }
        $lower = strtolower($trimmed);
        if (str_starts_with($lower, 'data:') || str_starts_with($lower, 'file:') || str_starts_with($lower, 'content:')) {
            return null;
        }
        if (str_starts_with($lower, 'preset:')) {
            return preg_match('/^preset:[a-z0-9_-]+$/', $trimmed) === 1 ? $trimmed : null;
        }

        return $trimmed;
    }

    /**
     * Logout user and revoke the current Sanctum access token.
     */
    public function logout(Request $request): JsonResponse
    {
        $token = $request->user()?->currentAccessToken();
        if ($token instanceof PersonalAccessToken) {
            $token->delete();
        }

        return response()->json(['message' => 'Successfully logged out']);
    }

    private function userFromBearer(Request $request): ?User
    {
        return $this->userFromPlainToken($request->bearerToken());
    }

    private function userFromSessionHeader(Request $request): ?User
    {
        return $this->userFromPlainToken($request->header('X-Session-Token'));
    }

    private function userFromPlainToken(mixed $plain): ?User
    {
        if (! is_string($plain) || $plain === '') {
            return null;
        }

        $accessToken = PersonalAccessToken::findToken($plain);
        $owner = $accessToken?->tokenable;

        return $owner instanceof User ? $owner : null;
    }

    private function linkFirebasePhone(User $user, string $uid, string $phone): User
    {
        $byUid = User::withTrashed()->where('firebase_uid', $uid)->first();
        if ($byUid && $byUid->id !== $user->id) {
            $this->rejectPhoneLink('This phone is already linked to another account.');
        }

        $byPhone = User::withTrashed()->where('phone_number', $phone)->first();
        if ($byPhone && $byPhone->id !== $user->id) {
            $this->rejectPhoneLink('This phone number is already in use.');
        }

        $user->firebase_uid = $uid;
        $user->phone_number = $phone;
        $user->phone_verified_at = now();
        $user->save();

        return $user;
    }

    private function findOrCreateFirebasePhoneUser(string $uid, string $phone): User
    {
        $byUid = User::withTrashed()->where('firebase_uid', $uid)->first();
        $byPhone = User::withTrashed()->where('phone_number', $phone)->first();

        if ($byUid && $byPhone && $byUid->id !== $byPhone->id) {
            $this->rejectPhoneLink('This phone number is linked to a different account.');
        }

        $user = $byUid ?? $byPhone;
        if ($user) {
            if ($user->trashed()) {
                $user->restore();
            }
            $user->firebase_uid = $uid;
            $user->phone_number = $phone;
            $user->phone_verified_at = now();
            $user->save();

            return $user;
        }

        $user = User::create([
            'username' => $this->uniqueUserValue('username', 'ph'.substr(preg_replace('/\D+/', '', $phone) ?: 'user', -8), 50),
            'email' => 'firebase.'.substr(hash('sha256', $uid), 0, 24).'@users.clips.invalid',
            'password' => Str::random(40),
            'display_name' => $phone,
            'handle' => $this->uniquePhoneHandle($phone),
            'phone_number' => $phone,
            'firebase_uid' => $uid,
        ]);
        $user->forceFill(['phone_verified_at' => now()])->save();

        return $user;
    }

    private function uniquePhoneHandle(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone) ?: 'user';
        $base = 'phone'.substr($digits, -8);

        return $this->uniqueUserValue('handle', $base.'@phone', 100);
    }

    private function uniqueUserValue(string $column, string $seed, int $maxLength): string
    {
        $seed = substr($seed, 0, $maxLength);
        for ($i = 0; $i < 30; $i++) {
            $suffix = $i === 0 ? '' : (string) $i;
            $candidate = substr($seed, 0, max(1, $maxLength - strlen($suffix))).$suffix;
            $taken = User::withTrashed()->where($column, $candidate)->exists();
            if (! $taken) {
                return $candidate;
            }
        }

        return substr($seed, 0, max(1, $maxLength - 6)).substr(bin2hex(random_bytes(3)), 0, 6);
    }

    private function rejectPhoneLink(string $message): never
    {
        throw new HttpResponseException(response()->json(['error' => $message], 409));
    }
}
