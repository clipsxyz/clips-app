<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ChatGroup;
use App\Models\ChatGroupMember;
use App\Models\Message;
use App\Models\MessageReaction;
use App\Models\User;
use App\Services\BoostAnalyticsService;
use App\Services\InteractionPushService;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

class MessageController extends Controller
{
    /**
     * Get conversation between two users
     */
    public function getConversation(Request $request, string $otherHandle): JsonResponse
    {
        $validator = Validator::make(['otherHandle' => $otherHandle], [
            'otherHandle' => 'required|string|exists:users,handle'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $conversationId = Message::getConversationId($user->handle, $otherHandle);

        $messages = Message::where('conversation_id', $conversationId)
            ->with(['replyToMessage', 'reactions'])
            ->orderBy('created_at', 'asc')
            ->get();

        $this->attachSenderAccountTypes($messages);
        $this->markIncomingDirectMessagesRead($user, $otherHandle);

        return response()->json($messages);
    }

    /**
     * Get conversation messages page (newest window) using keyset cursor.
     * Returns ascending items for chat UI rendering.
     */
    public function getConversationPaged(Request $request, string $otherHandle): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['otherHandle' => $otherHandle]), [
            'otherHandle' => 'required|string|exists:users,handle',
            'cursor' => 'nullable|string',
            'limit' => 'integer|min:1|max:100',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $conversationId = Message::getConversationId($user->handle, $otherHandle);
        $limit = (int) $request->get('limit', 50);
        $cursorState = $this->decodeThreadCursor((string) $request->get('cursor', ''));

        $query = Message::query()
            ->where('conversation_id', $conversationId)
            ->whereNull('chat_group_id')
            ->with(['replyToMessage', 'reactions']);

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('created_at', '=', $cursorState['created_at'])
                            ->where('id', '<', $cursorState['id']);
                    });
            });
        }

        $rows = $query->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc')
            ->limit($limit)
            ->get();

        $last = $rows->last();
        $nextCursor = null;
        if ($rows->count() === $limit && $last) {
            $nextCursor = $this->encodeThreadCursor(
                $last->created_at->format('Y-m-d H:i:s'),
                (string) $last->id
            );
        }

        $this->attachSenderAccountTypes($rows);
        $this->markIncomingDirectMessagesRead($user, $otherHandle);

        return response()->json([
            'items' => $rows->sortBy('created_at')->values(),
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null,
        ]);
    }

    /**
     * Get all conversations for authenticated user
     */
    public function getConversations(Request $request): JsonResponse
    {
        $user = Auth::user();
        $cursorState = $this->decodeConversationCursor((string) $request->get('cursor', ''));
        $limit = (int) $request->get('limit', 20);

        // Direct messages only (exclude group rows where recipient is null)
        $conversationIds = Message::query()
            ->whereNull('chat_group_id')
            ->where(function ($q) use ($user) {
                $q->where('sender_handle', $user->handle)
                    ->orWhere('recipient_handle', $user->handle);
            })
            ->distinct()
            ->pluck('conversation_id');

        $conversations = [];
        foreach ($conversationIds as $conversationId) {
            $latestMessage = Message::where('conversation_id', $conversationId)
                ->whereNull('chat_group_id')
                ->with('replyToMessage')
                ->orderBy('created_at', 'desc')
                ->first();

            if ($latestMessage) {
                $otherHandle = $latestMessage->sender_handle === $user->handle
                    ? $latestMessage->recipient_handle
                    : $latestMessage->sender_handle;

                $otherUser = User::where('handle', $otherHandle)->first();
                if (!$otherUser) {
                    continue;
                }

                $conversations[] = [
                    'type' => 'dm',
                    'conversation_id' => $conversationId,
                    'other_user' => [
                        'handle' => $otherUser->handle,
                        'display_name' => $otherUser->display_name,
                        'avatar_url' => $otherUser->avatar_url,
                        'account_type' => $otherUser->account_type,
                    ],
                    'latest_message' => $latestMessage,
                    'unread_count' => Message::where('conversation_id', $conversationId)
                        ->whereNull('chat_group_id')
                        ->whereRaw('LOWER(recipient_handle) = ?', [strtolower((string) $user->handle)])
                        ->where('is_system_message', false)
                        ->whereNull('read_at')
                        ->count(),
                    'group_updated_at' => null,
                    '_cursor_key' => 'dm:' . $conversationId,
                ];
            }
        }

        // Group chats: active memberships on non-deleted groups
        $memberships = ChatGroupMember::query()
            ->where('user_id', $user->id)
            ->whereNull('left_at')
            ->whereHas('chatGroup', fn ($q) => $q->whereNull('deleted_at'))
            ->with('chatGroup.creator:id,handle,account_type')
            ->get();

        foreach ($memberships as $gm) {
            $group = $gm->chatGroup;
            $latestMessage = Message::where('chat_group_id', $group->id)
                ->with('replyToMessage')
                ->orderBy('created_at', 'desc')
                ->first();

            $since = $gm->last_read_at ?? \Carbon\Carbon::createFromTimestampUTC(0);
            $unreadCount = Message::where('chat_group_id', $group->id)
                ->where('is_system_message', false)
                ->where('sender_handle', '!=', $user->handle)
                ->where('created_at', '>', $since)
                ->count();

            $conversations[] = [
                'type' => 'group',
                'conversation_id' => $group->conversation_id,
                'chat_group_id' => $group->id,
                'group' => [
                    'id' => $group->id,
                    'name' => $group->name,
                    'avatar_url' => $group->avatar_url,
                    'creator_id' => $group->creator_id,
                    'creator_handle' => $group->creator?->handle,
                ],
                'other_user' => null,
                'latest_message' => $latestMessage,
                'unread_count' => $unreadCount,
                'group_updated_at' => $group->updated_at,
                '_cursor_key' => 'group:' . $group->id,
            ];
        }

        usort($conversations, function ($a, $b) {
            $aTs = $a['latest_message']
                ? $a['latest_message']->created_at->getTimestamp()
                : ($a['group_updated_at'] ? $a['group_updated_at']->getTimestamp() : 0);
            $bTs = $b['latest_message']
                ? $b['latest_message']->created_at->getTimestamp()
                : ($b['group_updated_at'] ? $b['group_updated_at']->getTimestamp() : 0);

            $cmp = $bTs <=> $aTs;
            if ($cmp !== 0) {
                return $cmp;
            }

            return strcmp((string) $b['_cursor_key'], (string) $a['_cursor_key']);
        });

        if ($cursorState['ts'] !== null && $cursorState['key'] !== null) {
            $conversations = array_values(array_filter($conversations, function (array $row) use ($cursorState) {
                $rowTs = $row['latest_message']
                    ? $row['latest_message']->created_at->getTimestamp()
                    : ($row['group_updated_at'] ? $row['group_updated_at']->getTimestamp() : 0);
                $rowKey = (string) ($row['_cursor_key'] ?? '');
                if ($rowTs < $cursorState['ts']) return true;
                if ($rowTs > $cursorState['ts']) return false;
                return strcmp($rowKey, $cursorState['key']) < 0;
            }));
        }

        $slice = array_slice($conversations, 0, $limit);
        $hasMore = count($conversations) > $limit;
        $nextCursor = null;
        if ($hasMore && !empty($slice)) {
            $last = $slice[count($slice) - 1];
            $lastTs = $last['latest_message']
                ? $last['latest_message']->created_at->getTimestamp()
                : ($last['group_updated_at'] ? $last['group_updated_at']->getTimestamp() : 0);
            $lastKey = (string) ($last['_cursor_key'] ?? '');
            $nextCursor = $this->encodeConversationCursor($lastTs, $lastKey);
        }

        $paginated = array_map(static function (array $row) {
            unset($row['group_updated_at']);
            unset($row['_cursor_key']);

            return $row;
        }, $slice);

        return response()->json([
            'items' => $paginated,
            'nextCursor' => $nextCursor,
            'hasMore' => $hasMore
        ]);
    }

    private function markIncomingDirectMessagesRead($user, string $otherHandle): int
    {
        return (int) Message::query()
            ->whereNull('chat_group_id')
            ->whereNull('read_at')
            ->where('is_system_message', false)
            ->whereRaw('LOWER(recipient_handle) = ?', [strtolower((string) $user->handle)])
            ->whereRaw('LOWER(sender_handle) = ?', [strtolower($otherHandle)])
            ->update(['read_at' => now()]);
    }

    private function decodeConversationCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '' || $cursorValue === '0') {
            return ['ts' => null, 'key' => null];
        }

        if (ctype_digit($cursorValue)) {
            // Legacy numeric cursor support.
            return ['ts' => null, 'key' => null];
        }

        $encoded = strtr($cursorValue, '-_', '+/');
        $padding = strlen($encoded) % 4;
        if ($padding > 0) {
            $encoded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($encoded, true);
        if ($decoded === false || !str_contains($decoded, '|')) {
            return ['ts' => null, 'key' => null];
        }

        [$tsRaw, $key] = explode('|', $decoded, 2);
        if (!is_numeric($tsRaw) || $key === '') {
            return ['ts' => null, 'key' => null];
        }

        return ['ts' => (int) $tsRaw, 'key' => $key];
    }

    private function encodeConversationCursor(int $timestamp, string $key): string
    {
        return rtrim(strtr(base64_encode($timestamp . '|' . $key), '+/', '-_'), '=');
    }

    private function decodeThreadCursor(?string $cursor): array
    {
        $cursorValue = trim((string) ($cursor ?? ''));
        if ($cursorValue === '' || $cursorValue === '0') {
            return ['created_at' => null, 'id' => null];
        }

        $encoded = strtr($cursorValue, '-_', '+/');
        $padding = strlen($encoded) % 4;
        if ($padding > 0) {
            $encoded .= str_repeat('=', 4 - $padding);
        }
        $decoded = base64_decode($encoded, true);
        if ($decoded === false || !str_contains($decoded, '|')) {
            return ['created_at' => null, 'id' => null];
        }

        [$createdAt, $id] = explode('|', $decoded, 2);
        if (!$createdAt || !$id) {
            return ['created_at' => null, 'id' => null];
        }

        return ['created_at' => $createdAt, 'id' => $id];
    }

    private function encodeThreadCursor(string $createdAt, string $id): string
    {
        return rtrim(strtr(base64_encode($createdAt . '|' . $id), '+/', '-_'), '=');
    }

    /**
     * Group thread messages (same storage as DMs; conversation_id is grp:{uuid}).
     */
    public function getGroupConversation(Request $request, string $groupId): JsonResponse
    {
        $user = Auth::user();
        $group = ChatGroup::whereNull('deleted_at')->find($groupId);

        if (! $group) {
            return response()->json(['error' => 'Group not found'], 404);
        }

        if (! $group->hasActiveMember($user)) {
            return response()->json(['error' => 'Not a member of this group'], 403);
        }

        $group->loadMissing('creator:id,handle,account_type');

        $messages = Message::where('chat_group_id', $group->id)
            ->with(['replyToMessage', 'reactions'])
            ->orderBy('created_at', 'asc')
            ->get();

        $this->attachSenderAccountTypes($messages);

        return response()->json([
            'group' => [
                'id' => $group->id,
                'name' => $group->name,
                'avatar_url' => $group->avatar_url,
                'conversation_id' => $group->conversation_id,
                'creator_id' => $group->creator_id,
                'creator_handle' => $group->creator?->handle,
            ],
            'messages' => $messages,
        ]);
    }

    /**
     * Get group thread messages page (newest window) using keyset cursor.
     * Returns ascending items for chat UI rendering.
     */
    public function getGroupConversationPaged(Request $request, string $groupId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['groupId' => $groupId]), [
            'groupId' => 'required|uuid|exists:chat_groups,id',
            'cursor' => 'nullable|string',
            'limit' => 'integer|min:1|max:100',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $group = ChatGroup::whereNull('deleted_at')->find($groupId);

        if (! $group) {
            return response()->json(['error' => 'Group not found'], 404);
        }

        if (! $group->hasActiveMember($user)) {
            return response()->json(['error' => 'Not a member of this group'], 403);
        }

        $limit = (int) $request->get('limit', 50);
        $cursorState = $this->decodeThreadCursor((string) $request->get('cursor', ''));

        $query = Message::query()->where('chat_group_id', $group->id)->with(['replyToMessage', 'reactions']);

        if ($cursorState['created_at'] && $cursorState['id']) {
            $query->where(function ($q) use ($cursorState) {
                $q->where('created_at', '<', $cursorState['created_at'])
                    ->orWhere(function ($q2) use ($cursorState) {
                        $q2->where('created_at', '=', $cursorState['created_at'])
                            ->where('id', '<', $cursorState['id']);
                    });
            });
        }

        $rows = $query->orderBy('created_at', 'desc')
            ->orderBy('id', 'desc')
            ->limit($limit)
            ->get();

        $last = $rows->last();
        $nextCursor = null;
        if ($rows->count() === $limit && $last) {
            $nextCursor = $this->encodeThreadCursor(
                $last->created_at->format('Y-m-d H:i:s'),
                (string) $last->id
            );
        }

        $group->loadMissing('creator:id,handle,account_type');
        $this->attachSenderAccountTypes($rows);

        return response()->json([
            'group' => [
                'id' => $group->id,
                'name' => $group->name,
                'avatar_url' => $group->avatar_url,
                'conversation_id' => $group->conversation_id,
                'creator_id' => $group->creator_id,
                'creator_handle' => $group->creator?->handle,
            ],
            'items' => $rows->sortBy('created_at')->values(),
            'nextCursor' => $nextCursor,
            'hasMore' => $nextCursor !== null,
        ]);
    }

    /**
     * Mark group thread read for the current user (membership last_read_at).
     */
    public function markGroupRead(Request $request, string $groupId): JsonResponse
    {
        $user = Auth::user();
        $group = ChatGroup::whereNull('deleted_at')->find($groupId);

        if (! $group) {
            return response()->json(['error' => 'Group not found'], 404);
        }

        $updated = ChatGroupMember::where('chat_group_id', $group->id)
            ->where('user_id', $user->id)
            ->whereNull('left_at')
            ->update(['last_read_at' => now()]);

        if (! $updated) {
            return response()->json(['error' => 'Not an active member'], 403);
        }

        return response()->json(['success' => true]);
    }

    /**
     * Whether the messages table supports reply linkage. Keeps sends working on
     * environments where the reply migration hasn't been deployed yet.
     */
    private function replyColumnAvailable(): bool
    {
        static $available = null;

        if ($available === null) {
            $available = Schema::hasColumn('messages', 'reply_to_message_id');
        }

        return $available;
    }

    /** Whether the messages table supports the shared-post linkage column. */
    private function sourcePostColumnAvailable(): bool
    {
        static $available = null;

        if ($available === null) {
            $available = Schema::hasColumn('messages', 'source_post_id');
        }

        return $available;
    }

    /**
     * Coerce a client-supplied reply target into a safe message UUID (or null).
     * Malformed / optimistic ids are ignored rather than failing the whole send.
     */
    private function normalizeReplyTarget($value): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        $trimmed = trim($value);

        return ($trimmed !== '' && Str::isUuid($trimmed)) ? $trimmed : null;
    }

    /**
     * Shared-post id from either snake_case or camelCase body keys.
     * Caption text must not drop this — the DM card is keyed off the column, not the URL.
     */
    private function resolveSourcePostId(Request $request): ?string
    {
        if (! $this->sourcePostColumnAvailable()) {
            return null;
        }

        $raw = $request->input('source_post_id') ?? $request->input('sourcePostId');
        if (! is_string($raw)) {
            return null;
        }

        return $this->normalizeReplyTarget($raw);
    }

    /**
     * Send a message
     */
    public function sendMessage(Request $request): JsonResponse
    {
        if ($request->filled('chat_group_id')) {
            return $this->sendGroupMessage($request);
        }

        $validator = Validator::make($request->all(), [
            'recipient_handle' => 'required|string',
            'text' => 'nullable|string|max:1000',
            'image_url' => 'nullable|url|max:500',
            'is_system_message' => 'boolean',
            'source_post_id' => 'nullable|uuid|exists:posts,id',
            'sourcePostId' => 'nullable|uuid|exists:posts,id',
            'reply_to_message_id' => 'nullable|string|max:64',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (!$request->text && !$request->image_url) {
            return response()->json(['error' => 'Message must have text or image'], 400);
        }

        $user = Auth::user();
        $recipient = User::findByHandle((string) $request->recipient_handle);
        if (! $recipient) {
            return response()->json([
                'error' => 'Recipient not found',
                'message' => 'No user matches that handle',
            ], 404);
        }
        $recipientHandle = $recipient->handle;

        if ($user->handle === $recipientHandle) {
            return response()->json(['error' => 'Cannot send message to yourself'], 400);
        }

        // Check if user can send message (privacy check)
        if (!$recipient->canSendMessage($user)) {
            return response()->json([
                'error' => 'Cannot send message',
                'message' => 'You must follow this user to send them a message'
            ], 403);
        }

        $conversationId = Message::getConversationId($user->handle, $recipientHandle);
        $replyToId = $this->replyColumnAvailable()
            ? $this->normalizeReplyTarget($request->input('reply_to_message_id'))
            : null;
        if ($replyToId && ! Message::where('id', $replyToId)->where('conversation_id', $conversationId)->exists()) {
            return response()->json(['error' => 'Reply target is not part of this conversation'], 400);
        }

        $message = DB::transaction(function () use ($request, $user, $recipientHandle, $conversationId, $replyToId) {
            $isFirstConversationMessage = !Message::where('conversation_id', $conversationId)->exists();

            $attributes = [
                'conversation_id' => $conversationId,
                'sender_handle' => $user->handle,
                'recipient_handle' => $recipientHandle,
                'text' => $request->text,
                'image_url' => $request->image_url,
                'is_system_message' => $request->boolean('is_system_message', false),
            ];
            if ($replyToId) {
                $attributes['reply_to_message_id'] = $replyToId;
            }
            // Persist the shared/anchor post on the message row itself so the
            // thread can render the post card from structured data (and keep it
            // when the message text is a user caption rather than a share link).
            $sourcePostId = $this->resolveSourcePostId($request);
            if ($sourcePostId) {
                $attributes['source_post_id'] = $sourcePostId;
            }

            $message = Message::create($attributes);

            // TODO: Create notification if needed (sticker, reply detection)
            // This would be handled by a service or event listener
            if ($isFirstConversationMessage && !$request->boolean('is_system_message', false)) {
                BoostAnalyticsService::recordMessageStartForConversation(
                    $user->handle,
                    $recipientHandle,
                    $sourcePostId
                );
            }

            return $message;
        });

        if (! $request->boolean('is_system_message', false)) {
            try {
                app(InteractionPushService::class)->notifyDirectMessage($user, $recipient, $message);
            } catch (\Throwable $e) {
                Log::warning('Failed to dispatch DM push', [
                    'message_id' => $message->id ?? null,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        $message->setRelation('sender', $user);
        $payload = $message->toArray();
        $payload['source_post_id'] = $message->source_post_id;
        $payload['sourcePostId'] = $message->source_post_id;

        return response()->json($payload, 201);
    }

    protected function sendGroupMessage(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'chat_group_id' => 'required|uuid|exists:chat_groups,id',
            'text' => 'nullable|string|max:1000',
            'image_url' => 'nullable|url|max:500',
            'is_system_message' => 'boolean',
            'reply_to_message_id' => 'nullable|string|max:64',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        if (! $request->text && ! $request->image_url) {
            return response()->json(['error' => 'Message must have text or image'], 400);
        }

        $user = Auth::user();
        $group = ChatGroup::whereNull('deleted_at')->find($request->chat_group_id);

        if (! $group) {
            return response()->json(['error' => 'Group not found'], 404);
        }

        if (! $group->hasActiveMember($user)) {
            return response()->json(['error' => 'Not a member of this group'], 403);
        }

        $replyToId = $this->replyColumnAvailable()
            ? $this->normalizeReplyTarget($request->input('reply_to_message_id'))
            : null;
        if ($replyToId && ! Message::where('id', $replyToId)->where('conversation_id', $group->conversation_id)->exists()) {
            return response()->json(['error' => 'Reply target is not part of this conversation'], 400);
        }

        $attributes = [
            'conversation_id' => $group->conversation_id,
            'chat_group_id' => $group->id,
            'sender_handle' => $user->handle,
            'recipient_handle' => null,
            'text' => $request->text,
            'image_url' => $request->image_url,
            'is_system_message' => $request->boolean('is_system_message', false),
        ];
        if ($replyToId) {
            $attributes['reply_to_message_id'] = $replyToId;
        }

        $message = Message::create($attributes);

        if (! $request->boolean('is_system_message', false)) {
            try {
                app(InteractionPushService::class)->notifyGroupMessage($user, $group, $message);
            } catch (\Throwable $e) {
                Log::warning('Failed to dispatch group chat push', [
                    'message_id' => $message->id ?? null,
                    'group_id' => $group->id ?? null,
                    'error' => $e->getMessage(),
                ]);
            }
        }

        $message->setRelation('sender', $user);

        return response()->json($message, 201);
    }

    /**
     * Mark all messages in a conversation as read (for the authenticated user as recipient).
     */
    public function markConversationRead(Request $request, string $otherHandle): JsonResponse
    {
        $validator = Validator::make(['otherHandle' => $otherHandle], [
            'otherHandle' => 'required|string|exists:users,handle'
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $marked = $this->markIncomingDirectMessagesRead($user, $otherHandle);

        return response()->json(['success' => true, 'marked' => $marked]);
    }

    /**
     * Delete (unsend) a message the authenticated user sent.
     */
    public function destroy(string $messageId): JsonResponse
    {
        $validator = Validator::make(['messageId' => $messageId], [
            'messageId' => 'required|uuid',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $message = Message::query()->find($messageId);

        if (! $message) {
            return response()->json(['error' => 'Message not found'], 404);
        }

        if ($message->sender_handle !== $user->handle) {
            return response()->json(['error' => 'You can only delete your own messages'], 403);
        }

        $payload = [
            'id' => (string) $message->id,
            'chat_group_id' => $message->chat_group_id,
            'conversation_id' => $message->conversation_id,
        ];

        $message->delete();

        return response()->json(['success' => true] + $payload);
    }

    /**
     * Replace the text of a message the authenticated user sent.
     */
    public function update(Request $request, string $messageId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['messageId' => $messageId]), [
            'messageId' => 'required|uuid',
            'text' => 'required|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $text = trim((string) $request->input('text'));
        if ($text === '') {
            return response()->json(['error' => 'Message text is required'], 400);
        }

        $user = Auth::user();
        $message = Message::query()->find($messageId);

        if (! $message) {
            return response()->json(['error' => 'Message not found'], 404);
        }

        if ($message->sender_handle !== $user->handle) {
            return response()->json(['error' => 'You can only edit your own messages'], 403);
        }

        if ($message->is_system_message) {
            return response()->json(['error' => 'System messages cannot be edited'], 403);
        }

        $message->text = $text;
        $message->save();

        $fresh = $message->fresh();
        if ($fresh) {
            $fresh->setRelation('sender', $user);
        }
        $payload = ($fresh ?? $message)->toArray();
        $payload['source_post_id'] = $message->source_post_id;
        $payload['sourcePostId'] = $message->source_post_id;

        return response()->json($payload);
    }

    /**
     * Toggle one emoji on a message. The author gets an inbox notification only.
     * Removing a reaction does not send anything.
     */
    public function toggleReaction(Request $request, string $messageId): JsonResponse
    {
        $validator = Validator::make(array_merge($request->all(), ['messageId' => $messageId]), [
            'messageId' => 'required|uuid',
            'emoji' => 'required|string|min:1|max:16',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 400);
        }

        $user = Auth::user();
        $message = Message::query()->find($messageId);

        if (! $message) {
            return response()->json(['error' => 'Message not found'], 404);
        }

        if (! $this->viewerCanAccessMessage($user, $message)) {
            return response()->json(['error' => 'You cannot react to this message'], 403);
        }

        $emoji = trim((string) $request->input('emoji'));
        $existing = MessageReaction::query()
            ->where('message_id', $message->id)
            ->where('user_id', $user->id)
            ->where('emoji', $emoji)
            ->first();

        $added = false;
        if ($existing) {
            $existing->delete();
        } else {
            MessageReaction::create([
                'message_id' => $message->id,
                'user_id' => $user->id,
                'user_handle' => $user->handle,
                'emoji' => $emoji,
            ]);
            $added = true;
        }

        if ($added && strcasecmp((string) $message->sender_handle, (string) $user->handle) !== 0) {
            $author = User::findByHandle((string) $message->sender_handle);
            if ($author) {
                try {
                    app(InteractionPushService::class)->notifyMessageReaction(
                        $user,
                        $author,
                        $emoji,
                        $message->chat_group_id ? (string) $message->chat_group_id : null,
                    );
                } catch (\Throwable $e) {
                    Log::warning('Failed to dispatch message reaction notification', [
                        'message_id' => $message->id,
                        'error' => $e->getMessage(),
                    ]);
                }
            }
        }

        $reactions = MessageReaction::query()
            ->where('message_id', $message->id)
            ->orderBy('created_at')
            ->get();

        return response()->json([
            'added' => $added,
            'reactions' => Message::groupedReactions($reactions),
        ]);
    }

    private function viewerCanAccessMessage(User $user, Message $message): bool
    {
        if ($message->chat_group_id) {
            $group = ChatGroup::whereNull('deleted_at')->find($message->chat_group_id);

            return $group ? $group->hasActiveMember($user) : false;
        }

        return strcasecmp((string) $message->sender_handle, (string) $user->handle) === 0
            || strcasecmp((string) $message->recipient_handle, (string) $user->handle) === 0;
    }

    /**
     * Batch-attach sender `account_type` via case-insensitive handle lookup
     * so DM & group thread payloads show the right coloured verification tick.
     */
    private function attachSenderAccountTypes(iterable $messages): void
    {
        $lowerHandles = [];
        foreach ($messages as $message) {
            if (! $message instanceof Message) {
                continue;
            }
            $handle = strtolower(trim((string) $message->sender_handle));
            if ($handle !== '' && $handle !== 'system') {
                $lowerHandles[$handle] = true;
            }
        }

        if (empty($lowerHandles)) {
            return;
        }

        $users = User::query()
            ->whereIn(DB::raw('LOWER(handle)'), array_keys($lowerHandles))
            ->get(['id', 'handle', 'account_type']);

        $byHandle = [];
        foreach ($users as $sender) {
            $byHandle[strtolower(trim((string) $sender->handle))] = $sender;
        }

        foreach ($messages as $message) {
            if (! $message instanceof Message) {
                continue;
            }
            $key = strtolower(trim((string) $message->sender_handle));
            $message->setRelation('sender', $byHandle[$key] ?? null);
        }
    }
}


