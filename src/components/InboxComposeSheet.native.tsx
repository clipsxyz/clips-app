import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from './Avatar';
import VerifiedBadge from './VerifiedBadge.native';
import { parseSearchUsers, unifiedSearch, type SearchUser } from '../api/search';
import { createChatGroup, inviteUserToChatGroup } from '../api/chatGroups';
import { getAvatarForHandle } from '../api/users';
import { fetchUserProfile } from '../api/client';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';

export type ComposeSuggestedUser = {
    handle: string;
    displayName?: string;
    avatarUrl?: string;
    subtitle?: string;
    accountType?: string;
    verified?: boolean;
};

type SheetMode = 'new_message' | 'create_group' | 'invite_members';

type Props = {
    visible: boolean;
    initialMode?: SheetMode;
    currentUserHandle?: string | null;
    suggestedUsers: ComposeSuggestedUser[];
    onClose: () => void;
    onSelectDirectUser?: (handle: string) => void;
    onGroupCreated?: (group: { id: string; name: string }) => void;
    inviteGroupId?: string | null;
    inviteGroupName?: string | null;
    existingMemberHandles?: string[];
    onInvitedMembers?: (invitedHandles: string[]) => void;
};

function normHandle(handle?: string | null): string {
    return String(handle || '').replace(/^@/, '').trim().toLowerCase();
}

function shortDisplayName(handle: string, displayName?: string): string {
    const clean = (displayName || '').trim();
    if (clean) return clean;
    const raw = (handle || '').replace(/^@/, '').trim();
    const base = raw.split('@')[0]?.trim();
    return base || raw || 'User';
}

export default function InboxComposeSheet({
    visible,
    initialMode = 'new_message',
    currentUserHandle,
    suggestedUsers,
    onClose,
    onSelectDirectUser,
    onGroupCreated,
    inviteGroupId,
    inviteGroupName,
    existingMemberHandles,
    onInvitedMembers,
}: Props) {
    const insets = useSafeAreaInsets();
    const [mode, setMode] = useState<SheetMode>(initialMode);
    const [query, setQuery] = useState('');
    const [helperDismissed, setHelperDismissed] = useState(false);
    const [searchResults, setSearchResults] = useState<ComposeSuggestedUser[]>([]);
    const [searching, setSearching] = useState(false);
    const [profileMetaMap, setProfileMetaMap] = useState<
        Record<string, { displayName?: string; avatarUrl?: string; accountType?: string; verified?: boolean }>
    >({});

    // Create group state
    const [groupName, setGroupName] = useState('');
    const [selectedHandles, setSelectedHandles] = useState<string[]>([]);
    const [creatingGroup, setCreatingGroup] = useState(false);
    const [groupError, setGroupError] = useState<string | null>(null);

    const searchSeqRef = useRef(0);
    const fetchedMetaRef = useRef<Set<string>>(new Set());
    const viewerKey = normHandle(currentUserHandle);

    useEffect(() => {
        if (!visible) return;
        setMode(initialMode);
        setQuery('');
        setSearchResults([]);
        setSearching(false);
        setGroupName('');
        setSelectedHandles([]);
        setCreatingGroup(false);
        setGroupError(null);
    }, [visible, initialMode]);

    // Lightly enrich up to 8 suggested users with profile verification/accountType when sheet opens.
    useEffect(() => {
        if (!visible || suggestedUsers.length === 0) return;
        const candidates = suggestedUsers
            .filter((u) => {
                const key = normHandle(u.handle);
                if (!key || key === viewerKey) return false;
                if (u.accountType || fetchedMetaRef.current.has(key)) return false;
                return true;
            })
            .slice(0, 8);
        if (candidates.length === 0) return;
        let cancelled = false;
        candidates.forEach((u) => fetchedMetaRef.current.add(normHandle(u.handle)));
        void Promise.all(
            candidates.map(async (u) => {
                try {
                    const res = (await fetchUserProfile(u.handle)) as any;
                    const profile = res?.user ?? res;
                    if (!profile || cancelled) return;
                    const accountType = profile.account_type ?? profile.accountType ?? undefined;
                    const verified =
                        typeof profile.is_verified === 'boolean'
                            ? profile.is_verified
                            : typeof profile.verified === 'boolean'
                              ? profile.verified
                              : Boolean(accountType);
                    const key = normHandle(u.handle);
                    setProfileMetaMap((prev) => ({
                        ...prev,
                        [key]: {
                            displayName:
                                profile.display_name || profile.displayName || u.displayName,
                            avatarUrl: profile.avatar_url || profile.avatarUrl || u.avatarUrl,
                            accountType: accountType ? String(accountType) : undefined,
                            verified,
                        },
                    }));
                } catch {
                    // Best-effort enrichment only.
                }
            }),
        );
        return () => {
            cancelled = true;
        };
    }, [visible, suggestedUsers, viewerKey]);

    // Debounced live user search via existing unifiedSearch endpoint.
    useEffect(() => {
        if (!visible) return;
        const trimmed = query.trim();
        if (trimmed.length === 0) {
            setSearchResults([]);
            setSearching(false);
            return;
        }
        const seq = ++searchSeqRef.current;
        setSearching(true);
        const timer = setTimeout(() => {
            void (async () => {
                try {
                    const res = await unifiedSearch({
                        q: trimmed,
                        types: 'users',
                        usersLimit: 24,
                    });
                    if (seq !== searchSeqRef.current) return;
                    const parsed: SearchUser[] = parseSearchUsers(res);
                    const mapped: ComposeSuggestedUser[] = parsed
                        .filter((u) => normHandle(u.handle) !== viewerKey)
                        .map((u) => ({
                            handle: u.handle,
                            displayName: u.displayName,
                            avatarUrl: u.avatarUrl,
                            accountType: u.accountType,
                            verified: u.verified,
                        }));
                    setSearchResults(mapped);
                } catch {
                    if (seq === searchSeqRef.current) setSearchResults([]);
                } finally {
                    if (seq === searchSeqRef.current) setSearching(false);
                }
            })();
        }, 220);
        return () => clearTimeout(timer);
    }, [query, visible, viewerKey]);

    const existingMemberKeySet = useMemo(() => {
        const set = new Set<string>();
        if (mode === 'invite_members' && Array.isArray(existingMemberHandles)) {
            for (const h of existingMemberHandles) {
                const k = normHandle(h);
                if (k) set.add(k);
            }
        }
        return set;
    }, [mode, existingMemberHandles]);

    const enrichedSuggested = useMemo(() => {
        const seen = new Set<string>();
        const out: ComposeSuggestedUser[] = [];
        for (const item of suggestedUsers) {
            const key = normHandle(item.handle);
            if (!key || key === viewerKey || existingMemberKeySet.has(key) || seen.has(key)) continue;
            seen.add(key);
            const meta = profileMetaMap[key];
            out.push({
                handle: item.handle,
                displayName: meta?.displayName || item.displayName,
                avatarUrl: meta?.avatarUrl || item.avatarUrl || getAvatarForHandle(item.handle),
                subtitle: item.subtitle,
                accountType: meta?.accountType || item.accountType,
                verified: meta?.verified ?? item.verified,
            });
        }
        return out;
    }, [suggestedUsers, viewerKey, existingMemberKeySet, profileMetaMap]);

    const displayedUsers = useMemo(() => {
        const trimmed = query.trim().toLowerCase();
        if (!trimmed) return enrichedSuggested;
        // Merge instant local matches from suggestedUsers with live API results.
        const seen = new Set<string>();
        const merged: ComposeSuggestedUser[] = [];
        for (const u of searchResults) {
            const key = normHandle(u.handle);
            if (!key || key === viewerKey || existingMemberKeySet.has(key) || seen.has(key)) continue;
            seen.add(key);
            const meta = profileMetaMap[key];
            merged.push({
                ...u,
                displayName: meta?.displayName || u.displayName,
                avatarUrl: meta?.avatarUrl || u.avatarUrl || getAvatarForHandle(u.handle),
                accountType: meta?.accountType || u.accountType,
                verified: meta?.verified ?? u.verified,
            });
        }
        for (const u of enrichedSuggested) {
            const key = normHandle(u.handle);
            if (seen.has(key)) continue;
            if (
                key.includes(trimmed) ||
                (u.displayName || '').toLowerCase().includes(trimmed)
            ) {
                seen.add(key);
                merged.push(u);
            }
        }
        return merged;
    }, [query, enrichedSuggested, searchResults, viewerKey, existingMemberKeySet, profileMetaMap]);

    const toggleMemberSelection = useCallback((handle: string) => {
        const key = normHandle(handle);
        setSelectedHandles((prev) => {
            const exists = prev.some((h) => normHandle(h) === key);
            if (exists) return prev.filter((h) => normHandle(h) !== key);
            return [...prev, handle];
        });
    }, []);

    const handleCreateGroup = useCallback(async () => {
        if (creatingGroup) return;
        const trimmedName = groupName.trim();
        const resolvedName =
            trimmedName ||
            (selectedHandles.length > 0
                ? selectedHandles
                      .slice(0, 3)
                      .map((h) => shortDisplayName(h))
                      .join(', ')
                : '');
        if (!resolvedName) {
            setGroupError('Add a group name or select at least one person.');
            return;
        }
        setGroupError(null);
        setCreatingGroup(true);
        try {
            const created = await createChatGroup(resolvedName, currentUserHandle);
            if (!created?.id) {
                setGroupError('Could not create group right now. Please try again.');
                return;
            }
            if (selectedHandles.length > 0) {
                await Promise.allSettled(
                    selectedHandles.map((handle) => inviteUserToChatGroup(created.id, handle)),
                );
            }
            onGroupCreated?.({ id: created.id, name: created.name || resolvedName });
        } catch {
            setGroupError('Could not create group right now. Please try again.');
        } finally {
            setCreatingGroup(false);
        }
    }, [creatingGroup, currentUserHandle, groupName, onGroupCreated, selectedHandles]);

    const handleInviteMembers = useCallback(async () => {
        if (creatingGroup || !inviteGroupId || selectedHandles.length === 0) return;
        setGroupError(null);
        setCreatingGroup(true);
        try {
            const results = await Promise.allSettled(
                selectedHandles.map((handle) => inviteUserToChatGroup(inviteGroupId, handle)),
            );
            const invited: string[] = [];
            let firstError: string | null = null;
            results.forEach((res, idx) => {
                if (res.status === 'fulfilled') {
                    invited.push(selectedHandles[idx]);
                } else if (!firstError) {
                    const err: any = res.reason;
                    firstError =
                        err?.response?.message ||
                        err?.response?.error ||
                        err?.message ||
                        'Could not send invite right now.';
                }
            });
            if (invited.length === 0) {
                setGroupError(firstError || 'Could not send invite right now.');
                return;
            }
            onInvitedMembers?.(invited);
            onClose();
        } catch {
            setGroupError('Could not send invites right now. Please try again.');
        } finally {
            setCreatingGroup(false);
        }
    }, [creatingGroup, inviteGroupId, onClose, onInvitedMembers, selectedHandles]);

    const isMultiSelectMode = mode === 'create_group' || mode === 'invite_members';
    const canCreateGroup =
        !creatingGroup && (groupName.trim().length > 0 || selectedHandles.length > 0);
    const canInviteMembers =
        !creatingGroup && Boolean(inviteGroupId) && selectedHandles.length > 0;

    const renderUserRow = useCallback(
        ({ item }: { item: ComposeSuggestedUser }) => {
            const name = shortDisplayName(item.handle, item.displayName);
            const isSelected =
                isMultiSelectMode &&
                selectedHandles.some((h) => normHandle(h) === normHandle(item.handle));
            const showBadge =
                item.verified === true ||
                item.accountType === 'business' ||
                item.accountType === 'personal' ||
                item.accountType === 'creator';
            const badgeAccountType = resolveVerifiedAccountType(item.accountType);
            const subtitle = item.subtitle || `@${item.handle.replace(/^@/, '')}`;

            return (
                <TouchableOpacity
                    activeOpacity={0.72}
                    style={styles.userRow}
                    onPress={() => {
                        if (isMultiSelectMode) {
                            toggleMemberSelection(item.handle);
                        } else {
                            onSelectDirectUser?.(item.handle);
                        }
                    }}
                >
                    <Avatar src={item.avatarUrl} name={name} size={46} hideBorder />
                    <View style={styles.userRowContent}>
                        <View style={styles.userNameRow}>
                            <Text style={styles.userDisplayName} numberOfLines={1}>
                                {name}
                            </Text>
                            {showBadge ? (
                                <VerifiedBadge accountType={badgeAccountType} size={14} />
                            ) : null}
                        </View>
                        <Text style={styles.userSubtitle} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    </View>
                    {isMultiSelectMode ? (
                        <View style={[styles.selectCircle, isSelected && styles.selectCircleActive]}>
                            {isSelected ? (
                                <Icon name="checkmark" size={14} color="#101010" />
                            ) : null}
                        </View>
                    ) : null}
                </TouchableOpacity>
            );
        },
        [isMultiSelectMode, onSelectDirectUser, selectedHandles, toggleMemberSelection],
    );

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={false}
            statusBarTranslucent
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                style={[
                    styles.sheetRoot,
                    {
                        paddingTop: Math.max(insets.top, 12),
                        paddingBottom: Math.max(insets.bottom, 12),
                    },
                ]}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                {/* Header */}
                <View style={styles.headerBar}>
                    <TouchableOpacity
                        style={styles.headerLeftBtn}
                        onPress={() => {
                            if (mode === 'create_group' && initialMode === 'new_message') {
                                setMode('new_message');
                                setGroupError(null);
                            } else {
                                onClose();
                            }
                        }}
                        hitSlop={10}
                        accessibilityLabel={mode === 'create_group' ? 'Back' : 'Cancel'}
                    >
                        {mode === 'create_group' && initialMode === 'new_message' ? (
                            <Icon name="arrow-back" size={22} color="#F3F5F7" />
                        ) : (
                            <Text style={styles.headerCancelText}>Cancel</Text>
                        )}
                    </TouchableOpacity>

                    <Text style={styles.headerTitle} numberOfLines={1}>
                        {mode === 'create_group'
                            ? 'Create group chat'
                            : mode === 'invite_members'
                              ? inviteGroupName?.trim()
                                  ? `Invite to ${inviteGroupName.trim()}`
                                  : 'Invite members'
                              : 'New message'}
                    </Text>

                    <View style={styles.headerRightSlot}>
                        {mode === 'create_group' ? (
                            <TouchableOpacity
                                style={[
                                    styles.createActionPill,
                                    !canCreateGroup && styles.createActionPillDisabled,
                                ]}
                                disabled={!canCreateGroup}
                                onPress={() => {
                                    void handleCreateGroup();
                                }}
                                activeOpacity={0.85}
                            >
                                {creatingGroup ? (
                                    <ActivityIndicator size="small" color="#101010" />
                                ) : (
                                    <Text style={styles.createActionText}>Create</Text>
                                )}
                            </TouchableOpacity>
                        ) : mode === 'invite_members' ? (
                            <TouchableOpacity
                                style={[
                                    styles.createActionPill,
                                    !canInviteMembers && styles.createActionPillDisabled,
                                ]}
                                disabled={!canInviteMembers}
                                onPress={() => {
                                    void handleInviteMembers();
                                }}
                                activeOpacity={0.85}
                            >
                                {creatingGroup ? (
                                    <ActivityIndicator size="small" color="#101010" />
                                ) : (
                                    <Text style={styles.createActionText}>
                                        {selectedHandles.length > 0
                                            ? `Invite (${selectedHandles.length})`
                                            : 'Invite'}
                                    </Text>
                                )}
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </View>

                {/* Group name + selected members (Step 2 / Invite members) */}
                {isMultiSelectMode ? (
                    <View style={styles.groupFormSection}>
                        {mode === 'create_group' ? (
                            <View style={styles.groupNameInputWrap}>
                                <Icon name="people-outline" size={18} color="#7E828A" />
                                <TextInput
                                    style={styles.searchInput}
                                    value={groupName}
                                    onChangeText={(text) => {
                                        setGroupName(text);
                                        if (groupError) setGroupError(null);
                                    }}
                                    placeholder="Group name"
                                    placeholderTextColor="#7E828A"
                                    maxLength={60}
                                    returnKeyType="done"
                                />
                                {groupName.length > 0 ? (
                                    <TouchableOpacity onPress={() => setGroupName('')} hitSlop={8}>
                                        <Icon name="close-circle" size={17} color="#7E828A" />
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                        ) : null}

                        {groupError ? <Text style={styles.groupErrorText}>{groupError}</Text> : null}

                        {selectedHandles.length > 0 ? (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.selectedChipsRow}
                            >
                                {selectedHandles.map((handle) => (
                                    <TouchableOpacity
                                        key={normHandle(handle)}
                                        style={styles.selectedChip}
                                        onPress={() => toggleMemberSelection(handle)}
                                        activeOpacity={0.8}
                                    >
                                        <Text style={styles.selectedChipText} numberOfLines={1}>
                                            {shortDisplayName(handle)}
                                        </Text>
                                        <Icon name="close" size={13} color="#F3F5F7" />
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        ) : null}
                    </View>
                ) : null}

                {/* To: Search bar */}
                <View style={styles.searchBarWrap}>
                    {mode === 'new_message' ? (
                        <Text style={styles.toPrefix}>To:</Text>
                    ) : (
                        <Icon name="search-outline" size={18} color="#7E828A" />
                    )}
                    <TextInput
                        style={styles.searchInput}
                        value={query}
                        onChangeText={setQuery}
                        placeholder={isMultiSelectMode ? 'Search people to invite' : 'Search'}
                        placeholderTextColor="#7E828A"
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType="search"
                    />
                    {searching ? (
                        <ActivityIndicator size="small" color="#7E828A" />
                    ) : query.length > 0 ? (
                        <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
                            <Icon name="close-circle" size={17} color="#7E828A" />
                        </TouchableOpacity>
                    ) : null}
                </View>

                {/* Dismissible helper note (New message mode) */}
                {mode === 'new_message' && !helperDismissed ? (
                    <View style={styles.helperCard}>
                        <Text style={styles.helperText}>
                            People you follow receive messages directly in their Inbox. Messages to
                            others arrive in Requests.
                        </Text>
                        <TouchableOpacity
                            onPress={() => setHelperDismissed(true)}
                            hitSlop={10}
                            accessibilityLabel="Dismiss note"
                        >
                            <Icon name="close" size={16} color="#7E828A" />
                        </TouchableOpacity>
                    </View>
                ) : null}

                {/* Suggested / Search list */}
                <FlatList
                    style={styles.list}
                    keyboardShouldPersistTaps="handled"
                    data={displayedUsers}
                    keyExtractor={(item) => normHandle(item.handle)}
                    renderItem={renderUserRow}
                    ListHeaderComponent={
                        <>
                            {mode === 'new_message' && query.trim().length === 0 ? (
                                <TouchableOpacity
                                    style={styles.createGroupRow}
                                    activeOpacity={0.75}
                                    onPress={() => {
                                        setQuery('');
                                        setGroupError(null);
                                        setMode('create_group');
                                    }}
                                >
                                    <View style={styles.createGroupCircle}>
                                        <Icon name="people-outline" size={21} color="#F3F5F7" />
                                    </View>
                                    <View style={styles.createGroupCopy}>
                                        <Text style={styles.createGroupTitle}>Create group chat</Text>
                                        <Text style={styles.createGroupSub}>
                                            Invite people to a shared conversation
                                        </Text>
                                    </View>
                                    <Icon name="chevron-forward" size={18} color="#7E828A" />
                                </TouchableOpacity>
                            ) : null}
                            <Text style={styles.sectionLabel}>
                                {query.trim().length > 0 ? 'Results' : 'Suggested'}
                            </Text>
                        </>
                    }
                    ListEmptyComponent={
                        <View style={styles.emptyWrap}>
                            <Text style={styles.emptyTitle}>
                                {searching
                                    ? 'Searching...'
                                    : query.trim().length > 0
                                      ? 'No accounts found'
                                      : 'Search by name or handle'}
                            </Text>
                            {!searching && query.trim().length === 0 ? (
                                <Text style={styles.emptySub}>
                                    People you follow and recent chats will appear here.
                                </Text>
                            ) : null}
                        </View>
                    }
                />
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    sheetRoot: {
        flex: 1,
        backgroundColor: '#101010',
    },
    headerBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#222222',
    },
    headerLeftBtn: {
        minWidth: 64,
        alignItems: 'flex-start',
        justifyContent: 'center',
    },
    headerCancelText: {
        color: '#F3F5F7',
        fontSize: 15,
        fontWeight: '500',
    },
    headerTitle: {
        flex: 1,
        textAlign: 'center',
        color: '#F3F5F7',
        fontSize: 16,
        fontWeight: '700',
    },
    headerRightSlot: {
        minWidth: 64,
        alignItems: 'flex-end',
        justifyContent: 'center',
    },
    createActionPill: {
        backgroundColor: '#F3F5F7',
        borderRadius: 999,
        paddingHorizontal: 14,
        height: 30,
        alignItems: 'center',
        justifyContent: 'center',
    },
    createActionPillDisabled: {
        opacity: 0.35,
    },
    createActionText: {
        color: '#101010',
        fontSize: 13.5,
        fontWeight: '700',
    },
    groupFormSection: {
        paddingTop: 12,
    },
    groupNameInputWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        paddingHorizontal: 14,
        height: 44,
        borderRadius: 14,
        backgroundColor: '#1E1E1E',
        gap: 10,
    },
    groupErrorText: {
        color: '#F87171',
        fontSize: 12.5,
        marginHorizontal: 18,
        marginTop: 6,
    },
    selectedChipsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 10,
        gap: 8,
    },
    selectedChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 30,
        paddingHorizontal: 12,
        borderRadius: 999,
        backgroundColor: '#262626',
        borderWidth: 1,
        borderColor: '#F3F5F7',
    },
    selectedChipText: {
        color: '#F3F5F7',
        fontSize: 13,
        fontWeight: '600',
        maxWidth: 120,
    },
    searchBarWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginTop: 12,
        paddingHorizontal: 14,
        height: 44,
        borderRadius: 14,
        backgroundColor: '#1E1E1E',
        gap: 8,
    },
    toPrefix: {
        color: '#7E828A',
        fontSize: 15,
        fontWeight: '500',
    },
    searchInput: {
        flex: 1,
        color: '#F3F5F7',
        fontSize: 15,
        paddingVertical: 0,
    },
    helperCard: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        marginHorizontal: 16,
        marginTop: 10,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 12,
        backgroundColor: '#181818',
        borderWidth: 1,
        borderColor: '#262626',
    },
    helperText: {
        flex: 1,
        color: '#8A8D94',
        fontSize: 12.5,
        lineHeight: 17,
    },
    list: {
        flex: 1,
        marginTop: 8,
    },
    createGroupRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#222222',
    },
    createGroupCircle: {
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: '#1E1E1E',
        borderWidth: 1,
        borderColor: '#2E2E2E',
        alignItems: 'center',
        justifyContent: 'center',
    },
    createGroupCopy: {
        flex: 1,
        minWidth: 0,
    },
    createGroupTitle: {
        color: '#F3F5F7',
        fontSize: 15,
        fontWeight: '600',
    },
    createGroupSub: {
        color: '#7E828A',
        fontSize: 13,
        marginTop: 2,
    },
    sectionLabel: {
        color: '#7E828A',
        fontSize: 13,
        fontWeight: '600',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 8,
    },
    userRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 10,
        gap: 13,
    },
    userRowContent: {
        flex: 1,
        minWidth: 0,
    },
    userNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    userDisplayName: {
        color: '#F3F5F7',
        fontSize: 15,
        fontWeight: '600',
        flexShrink: 1,
    },
    userSubtitle: {
        color: '#7E828A',
        fontSize: 13,
        marginTop: 2,
    },
    selectCircle: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 1.5,
        borderColor: '#4A4C50',
        alignItems: 'center',
        justifyContent: 'center',
    },
    selectCircleActive: {
        backgroundColor: '#F3F5F7',
        borderColor: '#F3F5F7',
    },
    emptyWrap: {
        alignItems: 'center',
        paddingHorizontal: 28,
        paddingTop: 42,
    },
    emptyTitle: {
        color: '#F3F5F7',
        fontSize: 15,
        fontWeight: '600',
        textAlign: 'center',
    },
    emptySub: {
        color: '#7E828A',
        fontSize: 13.5,
        lineHeight: 19,
        textAlign: 'center',
        marginTop: 6,
    },
});
