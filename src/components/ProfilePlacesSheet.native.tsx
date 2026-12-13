import React, { useEffect, useState } from 'react';
import {
    Modal,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';

type PlacesTab = 'traveled' | 'favourites';

type Props = {
    visible: boolean;
    traveled: string[];
    favourites: string[];
    onDismiss: () => void;
    onSelectPlace: (place: string) => void;
    refreshing?: boolean;
    onRefresh?: () => void;
};

/**
 * Places sheet from View Profile (Traveled / Favourites, tap a row to open the feed).
 */
export default function ProfilePlacesSheet({
    visible,
    traveled,
    favourites,
    onDismiss,
    onSelectPlace,
    refreshing = false,
    onRefresh,
}: Props) {
    const insets = useSafeAreaInsets();
    const [tab, setTab] = useState<PlacesTab>('traveled');

    useEffect(() => {
        if (!visible) return;
        setTab(traveled.length > 0 ? 'traveled' : 'favourites');
    }, [visible, traveled.length]);

    const rows = tab === 'traveled' ? traveled : favourites;

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            statusBarTranslucent
            onRequestClose={onDismiss}
        >
            <View style={styles.overlay}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} />
                <View style={styles.sheet}>
                    <View style={styles.header}>
                        <View style={styles.handle} />
                        <View style={styles.titleRow}>
                            <Text style={styles.title}>Places</Text>
                            <TouchableOpacity
                                onPress={onDismiss}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                accessibilityLabel="Close places"
                            >
                                <Icon name="close" size={22} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                    </View>
                    <View style={styles.tabBar}>
                        <TouchableOpacity
                            style={[styles.tab, tab === 'traveled' && styles.tabActive]}
                            activeOpacity={0.7}
                            onPress={() => setTab('traveled')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: tab === 'traveled' }}
                        >
                            <Text style={[styles.tabLabel, tab === 'traveled' && styles.tabLabelActive]}>
                                Traveled
                            </Text>
                            <Text style={styles.tabCount}>{traveled.length}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.tab, tab === 'favourites' && styles.tabActive]}
                            activeOpacity={0.7}
                            onPress={() => setTab('favourites')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: tab === 'favourites' }}
                        >
                            <Text style={[styles.tabLabel, tab === 'favourites' && styles.tabLabelActive]}>
                                Favourites
                            </Text>
                            <Text style={styles.tabCount}>{favourites.length}</Text>
                        </TouchableOpacity>
                    </View>
                    <ScrollView
                        style={styles.body}
                        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
                        refreshControl={
                            onRefresh ? (
                                <RefreshControl
                                    refreshing={refreshing}
                                    onRefresh={onRefresh}
                                    tintColor="#FFFFFF"
                                />
                            ) : undefined
                        }
                    >
                        {rows.length > 0 ? (
                            rows.map((place) => (
                                <TouchableOpacity
                                    key={`${tab}-${place}`}
                                    style={styles.placeRow}
                                    activeOpacity={0.7}
                                    onPress={() => onSelectPlace(place)}
                                >
                                    <View style={styles.placeThumb}>
                                        <Icon
                                            name={tab === 'traveled' ? 'airplane-outline' : 'heart-outline'}
                                            size={22}
                                            color="#FFFFFF"
                                        />
                                    </View>
                                    <View style={styles.placeCopy}>
                                        <Text style={styles.placeTitle} numberOfLines={1}>
                                            {place}
                                        </Text>
                                        <Text style={styles.placeSubtitle}>See posts</Text>
                                    </View>
                                </TouchableOpacity>
                            ))
                        ) : (
                            <Text style={styles.empty}>
                                {tab === 'traveled' ? 'No places traveled yet.' : 'No favourite places yet.'}
                            </Text>
                        )}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    sheet: {
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        width: '100%',
        maxHeight: '78%',
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    header: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 4,
    },
    handle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#3A3A3C',
        marginBottom: 14,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: 32,
    },
    title: {
        fontSize: 16,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    tabBar: {
        flexDirection: 'row',
        marginTop: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#262626',
    },
    tab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: 'transparent',
        marginBottom: -StyleSheet.hairlineWidth,
    },
    tabActive: {
        borderBottomColor: '#FFFFFF',
    },
    tabLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: '#A8A8A8',
    },
    tabLabelActive: {
        color: '#FFFFFF',
    },
    tabCount: {
        fontSize: 14,
        fontWeight: '600',
        color: '#A8A8A8',
    },
    body: {
        flexGrow: 0,
    },
    placeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 16,
        paddingRight: 16,
        gap: 12,
    },
    placeThumb: {
        width: 56,
        height: 56,
        borderRadius: 8,
        backgroundColor: '#262626',
        alignItems: 'center',
        justifyContent: 'center',
    },
    placeCopy: {
        flex: 1,
        justifyContent: 'center',
        minHeight: 72,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#262626',
    },
    placeTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: '#FFFFFF',
    },
    placeSubtitle: {
        marginTop: 2,
        fontSize: 13,
        fontWeight: '400',
        color: '#A8A8A8',
    },
    empty: {
        fontSize: 14,
        color: '#A8A8A8',
        paddingHorizontal: 16,
        paddingVertical: 28,
    },
});
