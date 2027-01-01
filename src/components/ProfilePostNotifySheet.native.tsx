import React from 'react';
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import ProfilePostNotifyBell from './ProfilePostNotifyBell.native';
import type { ProfilePostNotifyLevel } from '../utils/profilePostNotifyPrefs';

const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

export type ProfilePostNotifySheetMode = 'menu' | 'confirm';

type Props = {
    visible: boolean;
    mode: ProfilePostNotifySheetMode;
    activeLevel: ProfilePostNotifyLevel;
    displayName: string;
    onClose: () => void;
    onChooseAll: () => void;
    onChooseNone: () => void;
};

/**
 * Post-notify picker — RN Modal (not gorhom) so it works on View Profile
 * the same way GazetteerAlertSheet does inside navigation stacks.
 */
export default function ProfilePostNotifySheet({
    visible,
    mode,
    activeLevel,
    displayName,
    onClose,
    onChooseAll,
    onChooseNone,
}: Props) {
    const insets = useSafeAreaInsets();
    const who = displayName.trim() || 'this user';

    if (!visible) return null;

    return (
        <Modal
            visible
            transparent
            animationType="slide"
            onRequestClose={onClose}
            statusBarTranslucent
        >
            <View style={styles.overlay}>
                <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <LinearGradient
                        colors={[...DISCOVER_CANVAS_COLORS]}
                        locations={[...DISCOVER_CANVAS_LOCATIONS]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={styles.sheetInner}
                    >
                        <View style={styles.handleWrap}>
                            <View style={styles.handle} />
                        </View>

                        <Text style={styles.gazetteerLabel}>Gazetteer says</Text>

                        {mode === 'menu' ? (
                            <>
                                <Text style={styles.title}>Post notifications</Text>
                                <Text style={styles.subtitle}>Get notified when this account posts.</Text>

                                <TouchableOpacity
                                    style={[styles.optionRow, activeLevel === 'all' && styles.optionRowActive]}
                                    onPress={onChooseAll}
                                >
                                    <Icon
                                        name="notifications"
                                        size={20}
                                        color="#FFFFFF"
                                    />
                                    <Text
                                        style={[
                                            styles.optionText,
                                            activeLevel === 'all' && styles.optionTextActive,
                                        ]}
                                    >
                                        All posts
                                    </Text>
                                    {activeLevel === 'all' ? (
                                        <Icon name="checkmark" size={18} color="#FFFFFF" />
                                    ) : null}
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={[styles.optionRow, activeLevel === 'off' && styles.optionRowActive]}
                                    onPress={onChooseNone}
                                >
                                    <Icon
                                        name="notifications-outline"
                                        size={20}
                                        color="#FFFFFF"
                                    />
                                    <Text
                                        style={[
                                            styles.optionText,
                                            activeLevel === 'off' && styles.optionTextActive,
                                        ]}
                                    >
                                        None
                                    </Text>
                                    {activeLevel === 'off' ? (
                                        <Icon name="checkmark" size={18} color="#FFFFFF" />
                                    ) : null}
                                </TouchableOpacity>

                                <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
                                    <Text style={styles.cancelText}>Cancel</Text>
                                </TouchableOpacity>
                            </>
                        ) : (
                            <>
                                <View style={styles.confirmIconWrap}>
                                    <ProfilePostNotifyBell active size={28} activeColor="#FFFFFF" />
                                </View>
                                <Text style={styles.title}>Notifications on</Text>
                                <Text style={styles.confirmMessage}>
                                    You'll get notified when <Text style={styles.confirmBold}>{who}</Text> posts.
                                </Text>
                                <TouchableOpacity style={styles.confirmBtn} onPress={onClose}>
                                    <Text style={styles.confirmBtnText}>Got it</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </LinearGradient>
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
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    sheet: {
        width: '100%',
        alignSelf: 'stretch',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    sheetInner: {
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: 'transparent',
    },
    handleWrap: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 28,
        marginBottom: 10,
    },
    handle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    gazetteerLabel: {
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
        color: '#FFFFFF',
        textAlign: 'center',
        marginBottom: 12,
    },
    title: {
        fontSize: 18,
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'center',
        marginBottom: 6,
    },
    subtitle: {
        fontSize: 14,
        color: 'rgba(255,255,255,0.78)',
        textAlign: 'center',
        marginBottom: 16,
        lineHeight: 20,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 14,
        paddingHorizontal: 12,
        borderRadius: 12,
        marginBottom: 8,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.22)',
        backgroundColor: 'rgba(0,0,0,0.32)',
    },
    optionRowActive: {
        borderColor: 'rgba(255,255,255,0.55)',
        backgroundColor: 'rgba(255,255,255,0.10)',
    },
    optionText: {
        flex: 1,
        fontSize: 15,
        fontWeight: '600',
        color: '#FFFFFF',
    },
    optionTextActive: {
        color: '#FFFFFF',
    },
    cancelBtn: {
        marginTop: 4,
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#2C2C2E',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    cancelText: {
        fontSize: 16,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    confirmIconWrap: {
        alignItems: 'center',
        marginBottom: 12,
        marginTop: 4,
    },
    confirmMessage: {
        fontSize: 15,
        color: 'rgba(255,255,255,0.78)',
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 20,
    },
    confirmBold: {
        fontWeight: '700',
        color: '#FFFFFF',
    },
    confirmBtn: {
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    confirmBtnText: {
        fontSize: 16,
        fontWeight: '700',
        color: '#0B0B0E',
    },
});
