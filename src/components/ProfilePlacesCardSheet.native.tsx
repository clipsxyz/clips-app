import React from 'react';
import {
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from './Avatar';
import VerifiedBadge from './VerifiedBadge.native';
import { formatProfileDisplayHandle } from '../utils/profileShareUrl';

type Props = {
    visible: boolean;
    traveled: string[];
    favourites: string[];
    avatarUrl?: string | null;
    name?: string;
    handle: string;
    accountType?: string | null;
    showEdit?: boolean;
    onEdit?: () => void;
    onDismiss: () => void;
    onSelectPlace?: (place: string) => void;
};

/**
 * Places pull-up used on the profile page: avatar hero, handle, count, and stacked place cards.
 */
export default function ProfilePlacesCardSheet({
    visible,
    traveled,
    favourites,
    avatarUrl,
    name,
    handle,
    accountType,
    showEdit = false,
    onEdit,
    onDismiss,
    onSelectPlace,
}: Props) {
    const insets = useSafeAreaInsets();
    const placeCount = traveled.length + favourites.length;

    const renderPlaceCard = (place: string, kind: 'Traveled' | 'Favourite') => {
        const body = (
            <>
                <View style={styles.badge}>
                    <Icon
                        name={kind === 'Traveled' ? 'airplane-outline' : 'heart-outline'}
                        size={22}
                        color="#FFFFFF"
                    />
                </View>
                <View style={styles.copy}>
                    <Text style={styles.placeName} numberOfLines={2}>
                        {place}
                    </Text>
                    <Text style={styles.placeSubtitle}>{kind}</Text>
                </View>
                <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.35)" />
            </>
        );

        if (onSelectPlace) {
            return (
                <TouchableOpacity
                    key={`${kind}-${place}`}
                    style={styles.card}
                    activeOpacity={0.75}
                    onPress={() => onSelectPlace(place)}
                    accessibilityRole="button"
                    accessibilityLabel={`${place}, ${kind}`}
                >
                    {body}
                </TouchableOpacity>
            );
        }

        return (
            <View key={`${kind}-${place}`} style={styles.card}>
                {body}
            </View>
        );
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            statusBarTranslucent
            onRequestClose={onDismiss}
        >
            <View style={styles.overlay}>
                <Pressable style={styles.backdrop} onPress={onDismiss} />
                <View
                    style={[
                        styles.sheet,
                        { paddingBottom: Math.max(insets.bottom, 16), maxHeight: '78%' },
                    ]}
                >
                    <LinearGradient
                        colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                        locations={[0, 0.65, 0.84, 1]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        pointerEvents="none"
                        style={StyleSheet.absoluteFill}
                    />
                    <View style={styles.handle} />
                    <View style={styles.hero}>
                        <Avatar
                            src={avatarUrl || undefined}
                            name={name || handle || 'User'}
                            size={72}
                            cornerRadius={12}
                            hideBorder
                        />
                        <View style={styles.heroCopy}>
                            <Text style={styles.title}>Places</Text>
                            <View style={styles.handleRow}>
                                <Text style={styles.handleText} numberOfLines={1}>
                                    {formatProfileDisplayHandle(handle)}
                                </Text>
                                <VerifiedBadge accountType={accountType} size={14} />
                            </View>
                            <Text style={styles.count}>
                                {placeCount === 1 ? '1 place' : `${placeCount} places`}
                            </Text>
                        </View>
                        {showEdit ? (
                            <TouchableOpacity
                                style={styles.editPill}
                                onPress={onEdit}
                                accessibilityRole="button"
                                accessibilityLabel="Edit places"
                            >
                                <Text style={styles.edit}>Edit</Text>
                            </TouchableOpacity>
                        ) : null}
                    </View>
                    <ScrollView contentContainerStyle={styles.list}>
                        {placeCount === 0 ? <Text style={styles.empty}>No places yet</Text> : null}
                        {traveled.map((place) => renderPlaceCard(place, 'Traveled'))}
                        {favourites.map((place) => renderPlaceCard(place, 'Favourite'))}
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
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.55)',
    },
    sheet: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
    },
    handle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        marginTop: 10,
        marginBottom: 14,
        backgroundColor: '#555555',
    },
    hero: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingBottom: 16,
        gap: 12,
    },
    heroCopy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    title: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
    },
    handleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 3,
    },
    handleText: {
        flexShrink: 1,
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
        fontWeight: '500',
    },
    count: {
        marginTop: 3,
        color: 'rgba(255,255,255,0.45)',
        fontSize: 12,
        fontWeight: '500',
    },
    list: {
        paddingHorizontal: 16,
        paddingBottom: 8,
        gap: 8,
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 12,
    },
    badge: {
        width: 48,
        height: 48,
        borderRadius: 10,
        backgroundColor: 'rgba(255,255,255,0.08)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    copy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    placeName: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    placeSubtitle: {
        marginTop: 2,
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
    },
    editPill: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 7,
        alignSelf: 'flex-start',
        marginTop: 4,
    },
    edit: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    empty: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: 15,
        textAlign: 'center',
        paddingVertical: 28,
        paddingHorizontal: 16,
    },
});
