import React, { useEffect, useState } from 'react';
import { DeviceEventEmitter, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import type { Post } from '../types';
import { getBoostWindow, updateBoostDelivery, type BoostWindow } from '../api/boost';
import {
    boostReachProgress,
    boostTimeProgress,
    formatBoostRemaining,
    formatBoostWindow,
    type BoostDurationHours,
} from '../utils/boostProgress';
import BoostSelectionModal from './BoostSelectionModal.native';
import { BOOST_STATUS_REFRESH_EVENT } from '../navigation/linking';

type Draft = {
    action: 'extend' | 'create';
    radiusKm: number;
    durationHours: BoostDurationHours;
    goal?: BoostWindow['goal'];
};

type Props = {
    post: Post;
    onExtend?: (draft: Draft) => void;
    onBoostAgain?: (draft: Draft) => void;
};

const DURATIONS: BoostDurationHours[] = [6, 12, 24, 72];

function asDuration(hours: number): BoostDurationHours {
    if (hours === 12 || hours === 24 || hours === 72) return hours;
    return 6;
}

export default function ActiveBoostStatusCard({ post, onExtend, onBoostAgain }: Props) {
    const [windowState, setWindowState] = useState<BoostWindow | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const [pickingExtend, setPickingExtend] = useState(false);
    const [localDraft, setLocalDraft] = useState<Draft | null>(null);
    const [busy, setBusy] = useState<'pause' | 'resume' | 'stop' | null>(null);

    useEffect(() => {
        let cancelled = false;
        const load = () => {
            void getBoostWindow(post.id).then((next) => {
                if (!cancelled) setWindowState(next);
            });
        };
        load();
        const timer = setInterval(() => setNow(Date.now()), 30000);
        const sub = DeviceEventEmitter.addListener(BOOST_STATUS_REFRESH_EVENT, load);
        return () => {
            cancelled = true;
            clearInterval(timer);
            sub.remove();
        };
    }, [post.id]);

    if (!windowState?.hasBoost || windowState.startsAt == null || windowState.expiresAt == null) {
        return null;
    }

    const remaining = windowState.paused
        ? windowState.timeRemaining
        : Math.max(0, windowState.expiresAt - now);
    const active = windowState.isActive && !windowState.stopped && (windowState.paused || remaining > 0);
    const totalMs = Math.max(1, (windowState.durationHours || 0) * 3600000);
    const timeProgress = windowState.paused
        ? 1 - Math.min(1, remaining / totalMs)
        : active
            ? boostTimeProgress(windowState.startsAt, windowState.expiresAt, now)
            : 1;
    const reach = windowState.eligibleUsersCount;
    const views = windowState.viewsDelivered;
    const goalLine = windowState.goal === 'profile_visits'
        ? `${windowState.profileVisits.toLocaleString()} profile visits`
        : windowState.goal === 'messages'
            ? `${windowState.messageStarts.toLocaleString()} messages`
            : reach > 0
                ? `${views.toLocaleString()} views of ${reach.toLocaleString()} estimated`
                : `${views.toLocaleString()} views`;
    const reachProgress = boostReachProgress(views, reach);
    const radius = windowState.radiusKm && windowState.radiusKm > 0 ? windowState.radiusKm : 2;
    const previousDuration = asDuration(windowState.durationHours);

    const startExtend = (hours: BoostDurationHours) => {
        const draft: Draft = { action: 'extend', radiusKm: radius, durationHours: hours, goal: windowState.goal };
        setPickingExtend(false);
        if (onExtend) {
            onExtend(draft);
            return;
        }
        setLocalDraft(draft);
    };

    const startAgain = () => {
        const draft: Draft = { action: 'create', radiusKm: radius, durationHours: previousDuration, goal: windowState.goal };
        if (onBoostAgain) {
            onBoostAgain(draft);
            return;
        }
        setLocalDraft(draft);
    };

    const applyDelivery = async (action: 'pause' | 'resume' | 'stop') => {
        setBusy(action);
        try {
            const next = await updateBoostDelivery(post.id, action);
            setWindowState(next);
            DeviceEventEmitter.emit(BOOST_STATUS_REFRESH_EVENT);
        } catch (err) {
            gazetteerAlert('Boost update failed', err instanceof Error ? err.message : 'Please try again.');
        } finally {
            setBusy(null);
        }
    };

    const changeDelivery = (action: 'pause' | 'resume' | 'stop') => {
        if (action === 'stop') {
            gazetteerAlert(
                'Stop this boost?',
                'Delivery ends now. The post stays up, and the unused time is not refunded.',
                [
                    { text: 'Keep it running', style: 'cancel' },
                    { text: 'Stop boost', style: 'destructive', onPress: () => { void applyDelivery('stop'); } },
                ],
            );
            return;
        }
        void applyDelivery(action);
    };

    return (
        <View style={styles.wrap}>
            <Text style={styles.kicker}>{windowState.paused ? 'Paused' : active ? 'Active boost' : 'Boost ended'}</Text>
            <Text style={styles.remaining}>
                {active || windowState.paused ? formatBoostRemaining(remaining) : 'Finished'}
            </Text>
            <Text style={styles.remainingMeta}>
                {windowState.paused
                    ? `left of ${formatBoostWindow(windowState.durationHours || previousDuration)}`
                    : active
                        ? `remaining of ${formatBoostWindow(windowState.durationHours || previousDuration)}`
                        : 'This boost has finished'}
            </Text>
            <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.round(timeProgress * 100)}%` }]} />
            </View>
            <Text style={styles.views}>{goalLine}</Text>
            {windowState.goal !== 'views' ? (
                <Text style={styles.viewsSecondary}>
                    {views.toLocaleString()} views{reach > 0 ? ` of ${reach.toLocaleString()} estimated` : ''}
                </Text>
            ) : null}
            {reach > 0 ? (
                <View style={styles.track}>
                    <View style={[styles.fillReach, { width: `${Math.round(reachProgress * 100)}%` }]} />
                </View>
            ) : null}
            {active ? (
                <>
                    {windowState.paused ? (
                        <Pressable
                            style={styles.row}
                            disabled={busy != null}
                            onPress={() => changeDelivery('resume')}
                        >
                            <Icon name="play-outline" size={22} color="#FFFFFF" />
                            <View style={styles.rowBody}>
                                <Text style={styles.rowTitle}>{busy === 'resume' ? 'Resuming…' : 'Resume'}</Text>
                                <Text style={styles.rowMeta}>Continue delivering this boost</Text>
                            </View>
                        </Pressable>
                    ) : (
                        <>
                            <Pressable style={styles.row} onPress={() => setPickingExtend((open) => !open)}>
                                <Icon name="time-outline" size={22} color="#FFFFFF" />
                                <View style={styles.rowBody}>
                                    <Text style={styles.rowTitle}>Extend boost</Text>
                                    <Text style={styles.rowMeta}>Add more time to this run</Text>
                                </View>
                                <Icon
                                    name={pickingExtend ? 'chevron-up' : 'chevron-down'}
                                    size={18}
                                    color="rgba(255,255,255,0.45)"
                                />
                            </Pressable>
                            {pickingExtend ? (
                                <View style={styles.durations}>
                                    {DURATIONS.map((hours) => (
                                        <Pressable key={hours} style={styles.duration} onPress={() => startExtend(hours)}>
                                            <Text style={styles.durationText}>{formatBoostWindow(hours)}</Text>
                                        </Pressable>
                                    ))}
                                </View>
                            ) : null}
                            <Pressable
                                style={styles.row}
                                disabled={busy != null}
                                onPress={() => changeDelivery('pause')}
                            >
                                <Icon name="pause-outline" size={22} color="#FFFFFF" />
                                <View style={styles.rowBody}>
                                    <Text style={styles.rowTitle}>{busy === 'pause' ? 'Pausing…' : 'Pause'}</Text>
                                    <Text style={styles.rowMeta}>Hold delivery and keep remaining time</Text>
                                </View>
                            </Pressable>
                        </>
                    )}
                    <Pressable
                        style={styles.row}
                        disabled={busy != null}
                        onPress={() => changeDelivery('stop')}
                    >
                        <Icon name="stop-outline" size={22} color="#FCA5A5" />
                        <View style={styles.rowBody}>
                            <Text style={styles.stopTitle}>{busy === 'stop' ? 'Stopping…' : 'Stop boost'}</Text>
                            <Text style={styles.rowMeta}>Ends delivery now. Unused time is not refunded.</Text>
                        </View>
                    </Pressable>
                </>
            ) : (
                <Pressable style={styles.row} onPress={startAgain}>
                    <Icon name="flash-outline" size={22} color="#FFFFFF" />
                    <View style={styles.rowBody}>
                        <Text style={styles.rowTitle}>Boost again</Text>
                        <Text style={styles.rowMeta}>Run this post with the last radius and duration</Text>
                    </View>
                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.45)" />
                </Pressable>
            )}
            <BoostSelectionModal
                isOpen={localDraft != null}
                post={post}
                selectedPost={post}
                checkoutAction={localDraft?.action === 'extend' ? 'extend' : 'create'}
                initialRadiusKm={localDraft?.radiusKm}
                initialDurationHours={localDraft?.durationHours}
                initialGoal={windowState.goal}
                startStep={3}
                onClose={() => setLocalDraft(null)}
                onSelect={() => setLocalDraft(null)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        paddingBottom: 8,
    },
    kicker: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '600',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 4,
    },
    remaining: {
        color: '#FFFFFF',
        fontSize: 28,
        fontWeight: '700',
        paddingHorizontal: 16,
    },
    remainingMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        marginTop: 2,
        marginBottom: 10,
        paddingHorizontal: 16,
    },
    track: {
        height: 3,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.12)',
        overflow: 'hidden',
        marginHorizontal: 16,
        marginBottom: 8,
    },
    fill: {
        height: '100%',
        borderRadius: 2,
        backgroundColor: '#FFFFFF',
    },
    fillReach: {
        height: '100%',
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.55)',
    },
    views: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '500',
        paddingHorizontal: 16,
        marginTop: 4,
    },
    viewsSecondary: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        paddingHorizontal: 16,
        marginTop: 2,
        marginBottom: 4,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 12,
        minHeight: 56,
    },
    rowBody: { flex: 1, minWidth: 0 },
    rowTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '500',
    },
    stopTitle: {
        color: '#FCA5A5',
        fontSize: 16,
        fontWeight: '500',
    },
    rowMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        marginTop: 2,
    },
    durations: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        paddingHorizontal: 16,
        paddingBottom: 8,
    },
    duration: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: '#2A2A2C',
    },
    durationText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
});
