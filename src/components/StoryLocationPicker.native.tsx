import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Keyboard,
    Modal,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    PLACE_SEARCH_DEBOUNCE_MS,
    PLACE_SEARCH_MIN_CHARS,
    searchLocations,
    type LocationSuggestion,
} from '../api/locations';

type NearbySeed = {
    local?: string;
    regional?: string;
    national?: string;
};

type Props = {
    visible: boolean;
    nearby?: NearbySeed | null;
    onClose: () => void;
    onSelect: (label: string) => void;
};

function suggestionLabel(row: LocationSuggestion): string {
    return String(row.display_name || row.name || '').trim();
}

function suggestionSubtitle(row: LocationSuggestion): string {
    const name = suggestionLabel(row).toLowerCase();
    const address = String(row.formatted_address || '').trim();
    if (address && address.toLowerCase() !== name) return address;
    const parts = [row.local, row.city, row.regional, row.country || row.national]
        .map((part) => String(part || '').trim())
        .filter((part, index, list) => part && list.indexOf(part) === index)
        .filter((part) => part.toLowerCase() !== name);
    return parts.join(' · ');
}

function seedPlaces(nearby?: NearbySeed | null): LocationSuggestion[] {
    const rows: LocationSuggestion[] = [];
    const push = (name: string | undefined, type: LocationSuggestion['type']) => {
        const label = String(name || '').trim();
        if (!label) return;
        if (rows.some((row) => suggestionLabel(row).toLowerCase() === label.toLowerCase())) return;
        rows.push({
            name: label,
            display_name: label,
            type,
            local: nearby?.local,
            regional: nearby?.regional,
            national: nearby?.national,
            country: nearby?.national,
        });
    };
    push(nearby?.local, 'local');
    push(nearby?.regional, 'city');
    push(nearby?.national, 'country');
    return rows;
}

function mergeSuggestions(primary: LocationSuggestion[], extra: LocationSuggestion[]): LocationSuggestion[] {
    const seen = new Set<string>();
    const merged: LocationSuggestion[] = [];
    for (const row of [...primary, ...extra]) {
        const key = suggestionLabel(row).toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(row);
    }
    return merged;
}

export default function StoryLocationPicker({ visible, nearby, onClose, onSelect }: Props) {
    const insets = useSafeAreaInsets();
    const searchRef = useRef<TextInput>(null);
    const [query, setQuery] = useState('');
    const [rows, setRows] = useState<LocationSuggestion[]>([]);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);

    const nearbyQuery = useMemo(() => {
        return String(nearby?.local || nearby?.regional || nearby?.national || '').trim();
    }, [nearby?.local, nearby?.national, nearby?.regional]);

    const loadNearby = useCallback(
        async (signal?: AbortSignal) => {
            const seeded = seedPlaces(nearby);
            if (!nearbyQuery) {
                setRows(seeded);
                return;
            }
            try {
                const results = await searchLocations(nearbyQuery, 20, 'all', signal);
                if (signal?.aborted) return;
                setRows(mergeSuggestions(seeded, results));
            } catch {
                if (signal?.aborted) return;
                setRows(seeded);
            }
        },
        [nearby, nearbyQuery],
    );

    const reloadNearby = useCallback(async () => {
        setRefreshing(true);
        setQuery('');
        try {
            await loadNearby();
        } finally {
            setRefreshing(false);
        }
    }, [loadNearby]);

    useEffect(() => {
        if (!visible) {
            setQuery('');
            setRows([]);
            setLoading(false);
            setRefreshing(false);
            return;
        }
        const ctrl = new AbortController();
        setLoading(true);
        void loadNearby(ctrl.signal).finally(() => {
            if (!ctrl.signal.aborted) setLoading(false);
        });
        const focusTimer = setTimeout(() => searchRef.current?.focus(), 280);
        return () => {
            ctrl.abort();
            clearTimeout(focusTimer);
        };
    }, [loadNearby, visible]);

    useEffect(() => {
        if (!visible) return;
        const trimmed = query.trim();
        const ctrl = new AbortController();
        const timer = setTimeout(async () => {
            if (!trimmed) {
                setLoading(true);
                try {
                    await loadNearby(ctrl.signal);
                } finally {
                    if (!ctrl.signal.aborted) setLoading(false);
                }
                return;
            }
            setLoading(true);
            try {
                if (trimmed.length < PLACE_SEARCH_MIN_CHARS) {
                    const localHits = seedPlaces(nearby).filter((row) =>
                        suggestionLabel(row).toLowerCase().includes(trimmed.toLowerCase()),
                    );
                    setRows(localHits);
                    return;
                }
                const results = await searchLocations(trimmed, 20, 'all', ctrl.signal);
                if (ctrl.signal.aborted) return;
                setRows(results);
            } catch {
                if (!ctrl.signal.aborted) setRows([]);
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }, PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            ctrl.abort();
            clearTimeout(timer);
        };
    }, [loadNearby, nearby, query, visible]);

    const trimmedQuery = query.trim();
    const showCustom =
        trimmedQuery.length > 0 &&
        !rows.some((row) => suggestionLabel(row).toLowerCase() === trimmedQuery.toLowerCase());

    const pick = (label: string) => {
        const next = label.trim();
        if (!next) return;
        Keyboard.dismiss();
        onSelect(next);
    };

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
            <View style={[styles.root, { paddingTop: Math.max(insets.top, 12) }]}>
                <View style={styles.header}>
                    <TouchableOpacity
                        onPress={onClose}
                        style={styles.headerBtn}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Close location picker"
                    >
                        <Icon name="close" size={26} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.title}>Select a location</Text>
                    <TouchableOpacity
                        onPress={() => {
                            void reloadNearby();
                        }}
                        style={styles.headerBtn}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel="Refresh nearby locations"
                    >
                        {refreshing ? (
                            <ActivityIndicator size="small" color="#8E8E93" />
                        ) : (
                            <Icon name="refresh" size={22} color="#8E8E93" />
                        )}
                    </TouchableOpacity>
                </View>

                <Text style={styles.helper}>People you share this content with can see the location you tag.</Text>

                <View style={styles.searchWrap}>
                    <Icon name="search" size={18} color="#8E8E93" />
                    <TextInput
                        ref={searchRef}
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search for a location..."
                        placeholderTextColor="#8E8E93"
                        style={styles.searchInput}
                        autoCorrect={false}
                        autoCapitalize="words"
                        returnKeyType="search"
                        underlineColorAndroid="transparent"
                    />
                </View>

                {loading && rows.length === 0 ? (
                    <ActivityIndicator color="#FFFFFF" style={styles.loader} />
                ) : (
                    <FlatList
                        data={rows}
                        keyExtractor={(item, index) => `${suggestionLabel(item)}-${index}`}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) }}
                        ListHeaderComponent={
                            showCustom ? (
                                <TouchableOpacity
                                    style={styles.row}
                                    onPress={() => pick(trimmedQuery)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Use ${trimmedQuery}`}
                                >
                                    <Text style={styles.rowTitle}>Use “{trimmedQuery}”</Text>
                                    <Text style={styles.rowSub}>Add this location</Text>
                                </TouchableOpacity>
                            ) : null
                        }
                        ListEmptyComponent={
                            loading ? null : (
                                <Text style={styles.empty}>
                                    {trimmedQuery ? 'No locations found' : 'Search for a place to tag'}
                                </Text>
                            )
                        }
                        renderItem={({ item }) => {
                            const label = suggestionLabel(item);
                            const subtitle = suggestionSubtitle(item);
                            return (
                                <TouchableOpacity
                                    style={styles.row}
                                    onPress={() => pick(label)}
                                    accessibilityRole="button"
                                    accessibilityLabel={label}
                                >
                                    <Text style={styles.rowTitle} numberOfLines={1}>
                                        {label}
                                    </Text>
                                    {subtitle ? (
                                        <Text style={styles.rowSub} numberOfLines={1}>
                                            {subtitle}
                                        </Text>
                                    ) : null}
                                </TouchableOpacity>
                            );
                        }}
                    />
                )}
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#0B0B0E',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 8,
        minHeight: 44,
    },
    headerBtn: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        flex: 1,
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: 17,
        fontWeight: '700',
    },
    helper: {
        marginTop: 10,
        marginBottom: 16,
        paddingHorizontal: 28,
        color: 'rgba(255,255,255,0.72)',
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
    },
    searchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginBottom: 8,
        paddingHorizontal: 12,
        minHeight: 44,
        borderRadius: 12,
        backgroundColor: '#2C2C2E',
        gap: 8,
    },
    searchInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 16,
        paddingVertical: 10,
    },
    loader: {
        marginTop: 28,
    },
    row: {
        paddingHorizontal: 20,
        paddingVertical: 14,
    },
    rowTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    rowSub: {
        marginTop: 3,
        color: '#8E8E93',
        fontSize: 13,
    },
    empty: {
        marginTop: 28,
        color: '#8E8E93',
        textAlign: 'center',
        fontSize: 14,
    },
});
