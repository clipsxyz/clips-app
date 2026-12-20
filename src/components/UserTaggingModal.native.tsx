import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Keyboard,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    type KeyboardEvent,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fetchFollowing } from '../api/client';
import { getFollowedUsers } from '../api/posts';
import { parseSearchUsers, unifiedSearch } from '../api/search';
import { getAvatarForHandle, resolveAvatarForUser } from '../api/users';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { useAuth } from '../context/Auth';
import Avatar from './Avatar.native';

type TagUser = {
    handle: string;
    displayName?: string;
    avatarUrl?: string;
};

type Props = {
    visible: boolean;
    onClose: () => void;
    onSelectUser: (handle: string, displayName: string) => void;
    taggedUsers: string[];
    /** Render inside the parent modal so Android does not tear down the preview surface. */
    embedded?: boolean;
    /** Newsfeed New post uses a full-height picker; Shorts keep the compact sheet. */
    presentation?: 'sheet' | 'fullscreen';
    /** When set, Done replaces the full tagged set, including removals. */
    onTaggedUsersChange?: (handles: string[]) => void;
};

function normalizeHandle(handle: string): string {
    return String(handle || '')
        .replace(/^@+/, '')
        .trim();
}

function handleKey(handle: string): string {
    return normalizeHandle(handle).toLowerCase();
}

function userFromFollowingRow(row: unknown): TagUser | null {
    if (typeof row === 'string') {
        const handle = normalizeHandle(row);
        if (!handle) return null;
        return { handle, displayName: handle, avatarUrl: getAvatarForHandle(handle) };
    }
    if (!row || typeof row !== 'object') return null;
    const record = row as Record<string, unknown>;
    const nested = record.user && typeof record.user === 'object' ? (record.user as Record<string, unknown>) : record;
    const handle = normalizeHandle(String(nested.handle || nested.user_handle || nested.userHandle || ''));
    if (!handle) return null;
    const displayName = String(nested.display_name || nested.displayName || nested.name || handle).trim();
    return {
        handle,
        displayName: displayName || handle,
        avatarUrl:
            (typeof nested.avatar_url === 'string' && nested.avatar_url) ||
            (typeof nested.avatarUrl === 'string' && nested.avatarUrl) ||
            resolveAvatarForUser(handle, nested) ||
            getAvatarForHandle(handle),
    };
}

function mergeUsers(primary: TagUser[], extra: TagUser[]): TagUser[] {
    const byHandle = new Map<string, TagUser>();
    for (const user of [...primary, ...extra]) {
        const key = handleKey(user.handle);
        if (!key || byHandle.has(key)) continue;
        byHandle.set(key, { ...user, handle: normalizeHandle(user.handle) });
    }
    return [...byHandle.values()];
}

export default function UserTaggingModalNative({
    visible,
    onClose,
    onSelectUser,
    taggedUsers,
    embedded = false,
    presentation = 'sheet',
    onTaggedUsersChange,
}: Props) {
    const fullscreen = presentation === 'fullscreen';
    const { user } = useAuth();
    const [searchQuery, setSearchQuery] = useState('');
    const [users, setUsers] = useState<TagUser[]>([]);
    const [suggestedUsers, setSuggestedUsers] = useState<TagUser[]>([]);
    const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
    const [pickedUsers, setPickedUsers] = useState<TagUser[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const searchInputRef = useRef<TextInput>(null);
    const insets = useSafeAreaInsets();
    const [keyboardHeight, setKeyboardHeight] = useState(0);

    const taggedKeys = useMemo(
        () => taggedUsers.map((handle) => handleKey(handle)).filter(Boolean),
        [taggedUsers],
    );

    useEffect(() => {
        if (!visible) return;
        setSearchQuery('');
        setUsers([]);
        setSelectedKeys(taggedUsers.map((handle) => handleKey(handle)).filter(Boolean));
        setPickedUsers(
            taggedUsers
                .map((handle) => userFromFollowingRow(handle))
                .filter((row): row is TagUser => Boolean(row)),
        );
        // Reset only when the sheet opens; taggedUsers is read from the open snapshot.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    useEffect(() => {
        if (!visible) return;
        let cancelled = false;
        const loadSuggested = async () => {
            setIsLoading(true);
            try {
                const mine = handleKey(user?.handle || '');
                let next: TagUser[] = [];
                if (isLaravelApiEnabled() && user?.handle) {
                    try {
                        const res: any = await fetchFollowing(user.handle, 0, 40);
                        const rows = Array.isArray(res?.items) ? res.items : [];
                        next = rows.map(userFromFollowingRow).filter((row): row is TagUser => Boolean(row));
                    } catch {
                        next = [];
                    }
                }
                if (user?.id) {
                    try {
                        const localHandles = await getFollowedUsers(String(user.id));
                        next = mergeUsers(
                            next,
                            localHandles
                                .map((handle) => userFromFollowingRow(handle))
                                .filter((row): row is TagUser => Boolean(row)),
                        );
                    } catch {
                        // Keep API follows if local cache fails.
                    }
                }
                if (!next.length) {
                    const fallback = await unifiedSearch({ q: 'a', types: 'users', usersLimit: 12 });
                    next = parseSearchUsers(fallback).map((row) => ({
                        handle: normalizeHandle(row.handle),
                        displayName: row.displayName,
                        avatarUrl: row.avatarUrl,
                    }));
                }
                const taggedRows = taggedUsers
                    .map((handle) => userFromFollowingRow(handle))
                    .filter((row): row is TagUser => Boolean(row));
                next = mergeUsers(taggedRows, next).filter((row) => handleKey(row.handle) !== mine);
                if (!cancelled) setSuggestedUsers(next);
            } catch {
                if (!cancelled) setSuggestedUsers([]);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };
        void loadSuggested();
        return () => {
            cancelled = true;
        };
    }, [taggedUsers, user?.handle, user?.id, visible]);

    useEffect(() => {
        if (!visible || !embedded) return;
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const onShow = (event: KeyboardEvent) => {
            setKeyboardHeight(event.endCoordinates?.height ?? 0);
        };
        const onHide = () => setKeyboardHeight(0);
        const showSub = Keyboard.addListener(showEvent, onShow);
        const hideSub = Keyboard.addListener(hideEvent, onHide);
        return () => {
            showSub.remove();
            hideSub.remove();
            setKeyboardHeight(0);
        };
    }, [embedded, visible]);

    useEffect(() => {
        if (!visible) return;
        const q = searchQuery.trim().replace(/^@/, '');
        if (!q) {
            setUsers([]);
            return;
        }
        let cancelled = false;
        const timer = setTimeout(async () => {
            setIsLoading(true);
            try {
                const result = await unifiedSearch({ q, types: 'users', usersLimit: 20 });
                const mapped = parseSearchUsers(result).map((row) => ({
                    handle: normalizeHandle(row.handle),
                    displayName: row.displayName,
                    avatarUrl: row.avatarUrl,
                }));
                if (!cancelled) setUsers(mapped);
            } catch {
                if (!cancelled) setUsers([]);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [visible, searchQuery]);

    const searching = Boolean(searchQuery.trim());
    const visibleUsers = searching ? users : suggestedUsers;
    const newlySelected = selectedKeys.filter((key) => !taggedKeys.includes(key));

    const toggleUser = (row: TagUser) => {
        const key = handleKey(row.handle);
        if (!key) return;
        setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
        setPickedUsers((prev) => mergeUsers(prev, [row]));
    };

    const confirmAdd = () => {
        const pool = mergeUsers(pickedUsers, mergeUsers(visibleUsers, suggestedUsers));
        if (onTaggedUsersChange) {
            const handles = selectedKeys
                .map((key) => pool.find((row) => handleKey(row.handle) === key)?.handle || key)
                .filter(Boolean);
            onTaggedUsersChange(handles);
            onClose();
            return;
        }
        newlySelected.forEach((key) => {
            const match = pool.find((row) => handleKey(row.handle) === key);
            const handle = match?.handle || key;
            onSelectUser(handle, match?.displayName || handle);
        });
        onClose();
    };

    const body = (
        <>
            {fullscreen ? (
                <View style={[styles.fullHeader, { paddingTop: Math.max(insets.top, 10) }]}>
                    <TouchableOpacity
                        style={styles.fullHeaderBtn}
                        onPress={onClose}
                        accessibilityRole="button"
                        accessibilityLabel="Close tag people"
                    >
                        <Icon name="close" size={24} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.fullHeaderTitle}>Tag people</Text>
                    <TouchableOpacity
                        style={styles.fullHeaderBtn}
                        onPress={confirmAdd}
                        accessibilityRole="button"
                        accessibilityLabel="Done tagging people"
                    >
                        <Text style={styles.fullHeaderDone}>Done</Text>
                    </TouchableOpacity>
                </View>
            ) : (
                <View style={styles.sheetTop}>
                    <View style={styles.grabber} />
                    <TouchableOpacity
                        style={styles.closeBtn}
                        onPress={onClose}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Close tag people"
                    >
                        <Icon name="chevron-down" size={22} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            )}

            <View style={[styles.searchWrap, fullscreen && styles.searchWrapFull]}>
                <Icon name="search" size={18} color="#8E8E93" style={styles.searchIcon} />
                <TextInput
                    ref={searchInputRef}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search"
                    placeholderTextColor="#8E8E93"
                    style={styles.searchInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                />
            </View>

            {fullscreen ? null : (
                <Text style={styles.helper}>Tagged people will appear on your Short</Text>
            )}

            <ScrollView
                style={fullscreen ? styles.listFull : styles.list}
                keyboardShouldPersistTaps="handled"
            >
                {isLoading && visibleUsers.length === 0 ? (
                    <ActivityIndicator color="#FFFFFF" style={styles.loader} />
                ) : visibleUsers.length === 0 ? (
                    <Text style={styles.empty}>
                        {searching ? 'No users found' : 'No suggested accounts yet'}
                    </Text>
                ) : (
                    visibleUsers.map((row) => {
                        const key = handleKey(row.handle);
                        const selected = selectedKeys.includes(key);
                        const subtitle =
                            row.displayName && handleKey(row.displayName) !== key
                                ? row.displayName
                                : '';
                        return (
                            <TouchableOpacity
                                key={row.handle}
                                style={[styles.userRow, fullscreen && styles.userRowFull]}
                                onPress={() => toggleUser(row)}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected }}
                                accessibilityLabel={`${selected ? 'Deselect' : 'Select'} @${row.handle}`}
                            >
                                <Avatar
                                    src={row.avatarUrl}
                                    name={row.displayName || row.handle}
                                    size={44}
                                />
                                <View style={styles.userCopy}>
                                    <Text style={styles.userName} numberOfLines={1}>
                                        {fullscreen && subtitle ? subtitle : row.handle}
                                    </Text>
                                    {fullscreen || subtitle ? (
                                        <Text style={styles.userHandle} numberOfLines={1}>
                                            {fullscreen ? `@${row.handle}` : subtitle}
                                        </Text>
                                    ) : null}
                                </View>
                                <View style={[styles.checkbox, selected ? styles.checkboxOn : null]}>
                                    {selected ? <Icon name="checkmark" size={14} color="#111111" /> : null}
                                </View>
                            </TouchableOpacity>
                        );
                    })
                )}
            </ScrollView>

            {fullscreen ? null : (
                <TouchableOpacity
                    style={[styles.addBtn, newlySelected.length === 0 && styles.addBtnDisabled]}
                    onPress={confirmAdd}
                    disabled={newlySelected.length === 0}
                    accessibilityRole="button"
                    accessibilityLabel="Add tagged people"
                >
                    <Text style={styles.addBtnText}>
                        {newlySelected.length > 0 ? `Add ${newlySelected.length}` : 'Add'}
                    </Text>
                </TouchableOpacity>
            )}
        </>
    );

    if (!visible) return null;

    if (embedded) {
        return (
            <View style={styles.embeddedRoot} pointerEvents="box-none">
                <TouchableOpacity style={styles.embeddedScrim} activeOpacity={1} onPress={onClose} />
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={[
                        styles.embeddedSheetWrap,
                        {
                            paddingBottom:
                                Platform.OS === 'android' ? keyboardHeight : 0,
                        },
                    ]}
                >
                    <LinearGradient
                        colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                        locations={[0, 0.65, 0.84, 1]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={[
                            styles.embeddedCard,
                            { paddingBottom: Math.max(insets.bottom, 16) },
                        ]}
                    >
                        {body}
                    </LinearGradient>
                </KeyboardAvoidingView>
            </View>
        );
    }

    if (fullscreen) {
        return (
            <Modal
                visible={visible}
                animationType="slide"
                onRequestClose={onClose}
                statusBarTranslucent
            >
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={[styles.fullRoot, { paddingBottom: Math.max(insets.bottom, 12) }]}
                >
                    {body}
                </KeyboardAvoidingView>
            </Modal>
        );
    }

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={onClose}
            statusBarTranslucent
        >
            <View style={styles.sheetOverlay}>
                <Pressable style={styles.sheetBackdrop} onPress={onClose} />
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.sheetAvoid}
                >
                    <LinearGradient
                        colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                        locations={[0, 0.65, 0.84, 1]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 16) }]}
                    >
                        {body}
                    </LinearGradient>
                </KeyboardAvoidingView>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    sheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    sheetBackdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    sheetAvoid: {
        width: '100%',
    },
    sheetCard: {
        width: '100%',
        backgroundColor: '#000000',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    embeddedRoot: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 20,
        justifyContent: 'flex-end',
        backgroundColor: '#07070c',
    },
    embeddedScrim: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: '#07070c',
    },
    embeddedSheetWrap: {
        width: '100%',
        maxHeight: '92%',
        justifyContent: 'flex-end',
    },
    embeddedCard: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        paddingHorizontal: 16,
        paddingTop: 8,
        maxHeight: '100%',
    },
    sheetTop: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 28,
        marginBottom: 10,
    },
    grabber: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    closeBtn: {
        position: 'absolute',
        right: 0,
        top: 0,
        width: 32,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 12,
        paddingHorizontal: 12,
        backgroundColor: '#2C2C2E',
        marginBottom: 14,
    },
    searchIcon: { marginRight: 8 },
    searchInput: { flex: 1, color: '#FFFFFF', fontSize: 16, paddingVertical: 11 },
    helper: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: 13,
        lineHeight: 18,
        textAlign: 'center',
        marginBottom: 16,
        paddingHorizontal: 12,
    },
    list: { maxHeight: 340 },
    loader: { marginVertical: 24 },
    empty: { color: '#8E8E93', textAlign: 'center', paddingVertical: 24, fontSize: 14 },
    fullRoot: {
        flex: 1,
        backgroundColor: '#121214',
        paddingHorizontal: 16,
    },
    fullHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 10,
    },
    fullHeaderBtn: {
        minWidth: 56,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    fullHeaderTitle: {
        color: '#FFFFFF',
        fontSize: 17,
        fontWeight: '700',
    },
    fullHeaderDone: {
        color: '#6C8CFF',
        fontSize: 16,
        fontWeight: '700',
    },
    searchWrapFull: {
        marginBottom: 8,
    },
    listFull: {
        flex: 1,
    },
    userRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
    },
    userRowFull: {
        paddingVertical: 14,
    },
    userCopy: { flex: 1 },
    userName: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
    userHandle: { color: '#8E8E93', fontSize: 13, marginTop: 2 },
    checkbox: {
        width: 22,
        height: 22,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.72)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkboxOn: {
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    addBtn: {
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 8,
    },
    addBtnDisabled: {
        opacity: 0.45,
    },
    addBtnText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '700',
    },
});
