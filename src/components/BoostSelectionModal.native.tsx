import React from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    ActivityIndicator,
    Animated,
    DeviceEventEmitter,
    Dimensions,
    Easing,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import type { Post } from '../types';
import { useAuth } from '../context/Auth';
import { estimateBoostPriceApi, updateAuthProfile, apiRequest } from '../api/client';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { confirmBoostCheckout, publishBoostActivated } from '../api/boost';
import { openStripeCheckout } from '../utils/stripeCheckoutNative';
import {
    boostQuoteCents,
    boostTotalCents,
    BOOST_SHORTS_UPSELL_CENTS,
    BOOST_UNIT_PRICE_EUR,
    STRIPE_MIN_CHARGE_CENTS,
    postSupportsShortsBoost,
    type BoostPlacements,
} from '../utils/boostQuote';
import { BOOST_ACTIVATED_EVENT, type BoostActivatedReceipt } from './BoostActivatedModal.native';
import { boostTileImageUri } from './BoostPostTile.native';
import Icon from 'react-native-vector-icons/Ionicons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import BoostWizardBottomSheet from './BoostWizardBottomSheet.native';

export type BoostFeedType = 'local' | 'regional' | 'national';
export type BoostGoal = 'views' | 'profile_visits' | 'messages';
export type BoostDuration = 6 | 12 | 24 | 72;
export type { BoostPlacements };

interface BoostSelectionModalProps {
    isOpen: boolean;
    post?: Post | null;
    selectedPost?: Post | null;
    checkoutAction?: 'create' | 'extend';
    initialRadiusKm?: number;
    initialDurationHours?: BoostDuration;
    initialGoal?: BoostGoal;
    startStep?: 1 | 2 | 3;
    onClose: () => void;
    onSelect: (
        feedType: BoostFeedType,
        price: number,
        meta?: {
            goal: BoostGoal;
            durationHours: BoostDuration;
            estimatedReach: string;
            radiusKm: number;
            eligibleUsersCount: number;
            placements?: BoostPlacements;
        }
    ) => void;
}

/** Android Modal windows sit outside the root SafeAreaProvider, so insets must be read in here. */
function BoostModalSafeArea({ children }: { children: (bottomInset: number) => React.ReactNode }) {
    const insets = useSafeAreaInsets();
    return <>{children(insets.bottom)}</>;
}

const goalOptions: Array<{ id: BoostGoal; label: string; detail: string }> = [
    { id: 'views', label: 'More views', detail: 'Show this post to more people' },
    { id: 'profile_visits', label: 'Profile visits', detail: 'Bring people to your profile' },
    { id: 'messages', label: 'Messages', detail: 'Get more replies and chats' },
];

const durationOptions: Array<{ hours: BoostDuration; label: string; multiplier: number }> = [
    { hours: 6, label: '6h', multiplier: 1 },
    { hours: 12, label: '12h', multiplier: 1.5 },
    { hours: 24, label: '24h', multiplier: 2.2 },
    { hours: 72, label: '3d', multiplier: 4 },
];

const EXTERNAL_CHECKOUT_MESSAGE = 'You are leaving Gazetteer to make a purchase on external web checkout. Gazetteer Direct offers discounted rates.';

function confirmExternalWebCheckout(): Promise<boolean> {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (accepted: boolean) => {
            if (settled) return;
            settled = true;
            resolve(accepted);
        };
        gazetteerAlert(
            'Gazetteer Direct',
            EXTERNAL_CHECKOUT_MESSAGE,
            [
                { text: 'Cancel', style: 'cancel', onPress: () => finish(false) },
                { text: 'Continue to Web', onPress: () => finish(true) },
            ],
            { cancelable: true, onDismiss: () => finish(false) },
        );
    });
}

const DEFAULT_LOCAL_BOUNDARY_KM = 2;
const DEFAULT_REGIONAL_BOUNDARY_KM = 6;

export default function BoostSelectionModal({
    isOpen,
    post,
    selectedPost,
    checkoutAction = 'create',
    initialRadiusKm,
    initialDurationHours,
    initialGoal,
    startStep = 1,
    onClose,
}: BoostSelectionModalProps) {
    const { user } = useAuth();
    const [activeStep, setActiveStep] = React.useState<1 | 2 | 3>(1);
    const [selectedDuration, setSelectedDuration] = React.useState<BoostDuration>(6);
    const [selectedGoal, setSelectedGoal] = React.useState<BoostGoal>(initialGoal ?? 'views');
    const [radiusKm, setRadiusKm] = React.useState<number>(2);
    const [localBoundaryKm, setLocalBoundaryKm] = React.useState<number>(DEFAULT_LOCAL_BOUNDARY_KM);
    const [regionalBoundaryKm, setRegionalBoundaryKm] = React.useState<number>(DEFAULT_REGIONAL_BOUNDARY_KM);
    const [showAdvancedBoundaries, setShowAdvancedBoundaries] = React.useState(false);
    const [showPricingDetails, setShowPricingDetails] = React.useState(false);
    const [eligibleUsersCount, setEligibleUsersCount] = React.useState<number | null>(null);
    const [estimateLoading, setEstimateLoading] = React.useState(false);
    const [isProcessing, setIsProcessing] = React.useState(false);
    const [payError, setPayError] = React.useState<string | null>(null);
    const [payNotice, setPayNotice] = React.useState<string | null>(null);
    const [estimateError, setEstimateError] = React.useState<string | null>(null);
    const [debouncedRadiusKm, setDebouncedRadiusKm] = React.useState<number>(2);
    const [sliderRadiusKm, setSliderRadiusKm] = React.useState<number>(2);
    const [isSliderDragging, setIsSliderDragging] = React.useState(false);
    const [incomingStep, setIncomingStep] = React.useState<1 | 2 | 3 | null>(null);
    const [slideDir, setSlideDir] = React.useState(1);
    const [stageWidth, setStageWidth] = React.useState(() => Dimensions.get('window').width);
    const [lockedBodyHeight, setLockedBodyHeight] = React.useState<number | null>(null);
    const [includeShorts, setIncludeShorts] = React.useState(false);
    const [hiddenForCheckout, setHiddenForCheckout] = React.useState(false);
    const trackX = React.useRef(new Animated.Value(0)).current;
    const stageWidthRef = React.useRef(Dimensions.get('window').width);
    const bodyHeightRef = React.useRef(0);
    const openedAtRef = React.useRef(0);
    const lastInitKeyRef = React.useRef<string | null>(null);
    const activePostForShorts = selectedPost ?? post ?? null;
    const activePostId = activePostForShorts?.id ? String(activePostForShorts.id) : '';
    const shortsAvailable = postSupportsShortsBoost(activePostForShorts);
    const placements: BoostPlacements =
        shortsAvailable && includeShorts ? 'feed_and_stories' : 'feed';

    React.useEffect(() => {
        if (!isOpen) {
            lastInitKeyRef.current = null;
            return;
        }
        const initKey = `${activePostId}:${checkoutAction}:${startStep}`;
        if (lastInitKeyRef.current === initKey) return;
        lastInitKeyRef.current = initKey;
        openedAtRef.current = Date.now();
        trackX.stopAnimation();
        trackX.setValue(0);
        setIncomingStep(null);
        setLockedBodyHeight(null);
        const nextRadius = initialRadiusKm && initialRadiusKm > 0 ? initialRadiusKm : 2;
        setRadiusKm(nextRadius);
        setSliderRadiusKm(nextRadius);
        setDebouncedRadiusKm(nextRadius);
        setSelectedDuration(initialDurationHours ?? 6);
        setSelectedGoal(initialGoal ?? 'views');
        // Fresh boost creation always opens on 1/3 (Goal); only extend skips ahead.
        setActiveStep(checkoutAction === 'extend' ? startStep : 1);
        setShowPricingDetails(false);
        setShowAdvancedBoundaries(false);
        // Default Shorts off (opt-in) so Newsfeed-only boosts never include + Shorts unless toggled on.
        setIncludeShorts(false);
    }, [
        isOpen,
        activePostId,
        checkoutAction,
        initialRadiusKm,
        initialDurationHours,
        initialGoal,
        startStep,
        trackX,
    ]);

    const effectiveLocalBoundary = Math.max(0.5, Number.isFinite(localBoundaryKm) ? localBoundaryKm : DEFAULT_LOCAL_BOUNDARY_KM);
    const effectiveRegionalBoundary = Math.max(
        effectiveLocalBoundary + 0.5,
        Number.isFinite(regionalBoundaryKm) ? regionalBoundaryKm : DEFAULT_REGIONAL_BOUNDARY_KM
    );

    const tier: 'standard' | 'premium' | 'featured' =
        radiusKm <= effectiveLocalBoundary ? 'standard' : radiusKm <= effectiveRegionalBoundary ? 'premium' : 'featured';
    const radius = Math.max(1, radiusKm);
    const duration = selectedDuration;
    const selectedOption: BoostFeedType =
        radiusKm <= effectiveLocalBoundary ? 'local' : radiusKm <= effectiveRegionalBoundary ? 'regional' : 'national';
    const debouncedSelectedOption: BoostFeedType =
        debouncedRadiusKm <= effectiveLocalBoundary
            ? 'local'
            : debouncedRadiusKm <= effectiveRegionalBoundary
                ? 'regional'
                : 'national';
    const derivedAudienceLabel =
        selectedOption === 'local' ? 'Local audience' : selectedOption === 'regional' ? 'Regional audience' : 'National audience';
    const selectedDurationMeta = durationOptions.find((d) => d.hours === selectedDuration) ?? durationOptions[0];
    const multiplier = selectedDurationMeta.multiplier;
    const rawStripeCents = eligibleUsersCount == null
        ? null
        : Math.round(eligibleUsersCount * BOOST_UNIT_PRICE_EUR.stripe * multiplier * 100);
    const audienceCents = eligibleUsersCount == null ? null : boostQuoteCents(eligibleUsersCount, multiplier, 'stripe');
    const stripeCents = audienceCents == null ? null : boostTotalCents(audienceCents, placements);
    const estimatedTotalPrice = stripeCents == null ? null : stripeCents / 100;
    const stripeMinimumApplied = rawStripeCents != null && rawStripeCents > 0 && rawStripeCents < STRIPE_MIN_CHARGE_CENTS;
    const estimatedReach = eligibleUsersCount != null ? `${eligibleUsersCount.toLocaleString()} users` : '--';
    const canContinue = estimatedTotalPrice != null && estimatedTotalPrice > 0 && !estimateLoading;

    React.useEffect(() => {
        let cancelled = false;
        const load = async () => {
            try {
                const [rawLocal, rawRegional] = await Promise.all([
                    AsyncStorage.getItem('clips:boostLocalBoundaryKm'),
                    AsyncStorage.getItem('clips:boostRegionalBoundaryKm'),
                ]);
                if (cancelled) return;
                const parsedLocal = rawLocal ? Number(rawLocal) : NaN;
                const parsedRegional = rawRegional ? Number(rawRegional) : NaN;
                if (Number.isFinite(parsedLocal) && parsedLocal > 0) setLocalBoundaryKm(parsedLocal);
                if (Number.isFinite(parsedRegional) && parsedRegional > 0) setRegionalBoundaryKm(parsedRegional);
            } catch {
                // no-op
            }
        };
        void load();
        return () => {
            cancelled = true;
        };
    }, []);

    React.useEffect(() => {
        void AsyncStorage.multiSet([
            ['clips:boostLocalBoundaryKm', String(effectiveLocalBoundary)],
            ['clips:boostRegionalBoundaryKm', String(effectiveRegionalBoundary)],
        ]).catch(() => {});
    }, [effectiveLocalBoundary, effectiveRegionalBoundary]);

    React.useEffect(() => {
        if (!isOpen) return;
        const hasCustomBoundaries =
            Math.abs(effectiveLocalBoundary - DEFAULT_LOCAL_BOUNDARY_KM) > 0.001 ||
            Math.abs(effectiveRegionalBoundary - DEFAULT_REGIONAL_BOUNDARY_KM) > 0.001;
        setShowAdvancedBoundaries(hasCustomBoundaries);
    }, [isOpen, effectiveLocalBoundary, effectiveRegionalBoundary]);

    React.useEffect(() => {
        if (!isOpen) return;
        setDebouncedRadiusKm(radiusKm);
        setSliderRadiusKm(radiusKm);
    }, [isOpen, radiusKm]);

    React.useEffect(() => {
        if (isSliderDragging) return;
        setSliderRadiusKm(radiusKm);
    }, [radiusKm, isSliderDragging]);

    React.useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedRadiusKm(radiusKm);
        }, 180);
        return () => clearTimeout(timer);
    }, [radiusKm]);

    React.useEffect(() => {
        const useLaravel = isLaravelApiEnabled();
        if (!useLaravel || !user?.id) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            void AsyncStorage.getItem('authToken')
                .then((token) => {
                    if (!token || cancelled) return;
                    return updateAuthProfile({
                        boost_local_boundary_km: Number(effectiveLocalBoundary.toFixed(1)),
                        boost_regional_boundary_km: Number(effectiveRegionalBoundary.toFixed(1)),
                    } as any);
                })
                .catch(() => {});
        }, 700);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [user?.id, effectiveLocalBoundary, effectiveRegionalBoundary]);

    React.useEffect(() => {
        let cancelled = false;

        async function run() {
            if (!user?.id || !debouncedRadiusKm || debouncedRadiusKm <= 0) {
                setEligibleUsersCount(null);
                setEstimateError(null);
                return;
            }

            setEstimateLoading(true);
            setEstimateError(null);

            const useLaravel = isLaravelApiEnabled();
            try {
                if (useLaravel) {
                    const res = await estimateBoostPriceApi({
                        feedType: debouncedSelectedOption,
                        userId: user.id,
                        radiusKm: debouncedRadiusKm,
                        durationHours: selectedDuration,
                    });
                    if (cancelled) return;
                    setEligibleUsersCount(typeof res.eligibleUsersCount === 'number' ? res.eligibleUsersCount : null);
                } else {
                    const baseByFeed: Record<BoostFeedType, number> = { local: 1200, regional: 2600, national: 5400 };
                    const eligible = Math.max(0, Math.round(baseByFeed[debouncedSelectedOption] * (debouncedRadiusKm / 2)));
                    if (cancelled) return;
                    setEligibleUsersCount(eligible);
                }
            } catch (e: any) {
                if (cancelled) return;
                setEstimateError(e?.message ?? 'Could not estimate boost');
                setEligibleUsersCount(null);
            } finally {
                if (!cancelled) setEstimateLoading(false);
            }
        }

        void run();
        return () => {
            cancelled = true;
        };
    }, [debouncedRadiusKm, debouncedSelectedOption, selectedDuration, user?.id]);

    const finishSlide = React.useCallback((next: 1 | 2 | 3) => {
        trackX.stopAnimation();
        trackX.setValue(0);
        setActiveStep(next);
        setIncomingStep(null);
        setLockedBodyHeight(null);
    }, [trackX]);

    React.useEffect(() => {
        if (incomingStep == null) return;
        const width = Math.max(1, stageWidthRef.current);
        const forward = slideDir >= 0;
        trackX.setValue(forward ? 0 : -width);
        const anim = Animated.timing(trackX, {
            toValue: forward ? -width : 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        });
        let stopped = false;
        let finishedOk = false;
        anim.start(({ finished }) => {
            if (!finished || stopped) return;
            finishedOk = true;
            finishSlide(incomingStep);
        });
        return () => {
            stopped = true;
            if (!finishedOk) anim.stop();
        };
    }, [finishSlide, incomingStep, slideDir, trackX]);

    React.useEffect(() => {
        if (isOpen) return;
        setActiveStep(1);
        setIncomingStep(null);
        setLockedBodyHeight(null);
        setHiddenForCheckout(false);
        trackX.setValue(0);
    }, [isOpen, trackX]);

    const commitSliderRadius = React.useCallback((value?: number) => {
        setIsSliderDragging(false);
        const source = typeof value === 'number' ? value : sliderRadiusKm;
        const next = Number(source.toFixed(1));
        if (Number.isFinite(next) && next > 0 && next !== radiusKm) {
            setRadiusKm(next);
        }
    }, [sliderRadiusKm, radiusKm]);

    const activePost = selectedPost ?? post ?? null;
    if (!isOpen || !activePost) return null;

    const handleContinueToPayment = async () => {
        const postId = activePost.id;
        if (!postId || eligibleUsersCount == null || estimatedTotalPrice == null || estimatedTotalPrice <= 0 || isProcessing) return;
        if (Platform.OS === 'ios') {
            const proceed = await confirmExternalWebCheckout();
            if (!proceed) return;
        }
        setIsProcessing(true);
        setPayError(null);
        setPayNotice(null);
        try {
            const data = await apiRequest('/boosts/create-checkout-session', {
                method: 'POST',
                body: JSON.stringify({
                    post_id: postId,
                    radius,
                    tier,
                    duration,
                    gateway: 'stripe',
                    action: checkoutAction,
                    goal: selectedGoal,
                    placements,
                }),
            }) as {
                checkout_url?: string;
                session_id?: string;
                amount_cents?: number;
                placements?: BoostPlacements;
                error?: string;
            };
            if (data?.error) throw new Error(data.error);
            const checkoutUrl = String(data?.checkout_url || '').trim();
            if (!checkoutUrl) throw new Error('Checkout link was not returned');
            // Hide the Boost wizard once the checkout browser covers the screen so
            // returning from Stripe lands cleanly without flashing/collapsing the sheet.
            const hideTimer = setTimeout(() => {
                setHiddenForCheckout(true);
            }, 350);
            let outcome: Awaited<ReturnType<typeof openStripeCheckout>>;
            try {
                outcome = await openStripeCheckout(checkoutUrl);
            } finally {
                clearTimeout(hideTimer);
            }
            if (outcome.outcome === 'success') {
                setHiddenForCheckout(true);
                const sessionId = outcome.sessionId || data.session_id;
                let feedType = selectedOption;
                if (sessionId) {
                    const confirmed = await confirmBoostCheckout(sessionId);
                    if (confirmed.feed_type) feedType = confirmed.feed_type;
                }
                const receipt: BoostActivatedReceipt = {
                    postId: String(postId),
                    postTitle: (activePost.text || activePost.caption || '').trim() || undefined,
                    postThumbnailUri: boostTileImageUri(activePost),
                    goal: selectedGoal,
                    radiusKm: radius,
                    feedType,
                    placements: data.placements ?? placements,
                    durationHours: selectedDuration,
                    estimatedReachCount: eligibleUsersCount,
                    amountCents:
                        typeof data.amount_cents === 'number' && data.amount_cents > 0
                            ? data.amount_cents
                            : stripeCents,
                    paymentMethod: 'Stripe',
                    action: checkoutAction,
                };
                onClose();
                await publishBoostActivated(String(postId), feedType, {
                    userId: user?.id ? String(user.id) : '',
                    durationHours: selectedDuration,
                    sessionId,
                });
                // Let the browser-dismiss transition settle before revealing the receipt card.
                await new Promise<void>((resolve) => setTimeout(resolve, 120));
                DeviceEventEmitter.emit(BOOST_ACTIVATED_EVENT, receipt);
            } else {
                setHiddenForCheckout(false);
            }
        } catch (error) {
            setHiddenForCheckout(false);
            setPayError(error instanceof Error ? error.message : 'Payment could not be completed.');
        } finally {
            setIsProcessing(false);
        }
    };

    const adjustRadius = (delta: number) => {
        setRadiusKm((prev) => Math.max(0.5, Number((prev + delta).toFixed(1))));
    };

    const goBack = () => {
        if (incomingStep != null) return;
        if (activeStep === 1) {
            onClose();
            return;
        }
        transitionTo((activeStep - 1) as 1 | 2 | 3);
    };

    const goForward = () => {
        if (incomingStep != null || activeStep >= 3) return;
        // Prevent a lingering/double tap on a Your Posts tile from tapping through onto Next.
        if (Date.now() - openedAtRef.current < 320) return;
        transitionTo((activeStep + 1) as 1 | 2 | 3);
    };

    const transitionTo = (next: 1 | 2 | 3) => {
        if (incomingStep != null || next === activeStep) return;
        const forward = next > activeStep;
        const width = Math.max(1, stageWidthRef.current);
        trackX.setValue(forward ? 0 : -width);
        setSlideDir(forward ? 1 : -1);
        const measured = bodyHeightRef.current;
        setLockedBodyHeight(measured > 0 ? measured : null);
        setIncomingStep(next);
    };

    const pageWidth = Math.max(1, stageWidth);
    const sliding = incomingStep != null;
    const pages: Array<1 | 2 | 3> = !sliding || incomingStep == null
        ? [activeStep]
        : slideDir >= 0
            ? [activeStep, incomingStep]
            : [incomingStep, activeStep];
    const StageView = sliding ? Animated.View : View;
    const checkoutLayout = activeStep === 3 || incomingStep === 3;
    const shownStep = incomingStep ?? activeStep;

    const goalIcon = (id: BoostGoal) =>
        id === 'profile_visits' ? 'person-outline' : id === 'messages' ? 'chatbubble-outline' : 'eye-outline';
    const totalLabel = estimatedTotalPrice != null ? `€${estimatedTotalPrice.toFixed(2)}` : '--';

    const shortsRow = shortsAvailable ? (
        <Pressable
            style={styles.optionRow}
            onPress={() => setIncludeShorts((prev) => !prev)}
            accessibilityRole="switch"
            accessibilityState={{ checked: includeShorts }}
            accessibilityLabel="Also run in Shorts"
        >
            <Icon name="play-circle-outline" size={22} color="#FFFFFF" />
            <View style={styles.optionBody}>
                <Text style={styles.optionTitle}>Also run in Shorts</Text>
                <Text style={styles.optionMeta}>+€{(BOOST_SHORTS_UPSELL_CENTS / 100).toFixed(2)} · Newsfeed stays included</Text>
            </View>
            <View style={[styles.toggle, includeShorts && styles.toggleOn]}>
                <View style={[styles.toggleKnob, includeShorts && styles.toggleKnobOn]} />
            </View>
        </Pressable>
    ) : null;

    return (
        <Modal visible={isOpen && !hiddenForCheckout} transparent animationType="fade" onRequestClose={onClose}>
          <SafeAreaProvider>
            <BoostModalSafeArea>
            {(bottomInset) => (
            <View style={styles.backdrop}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
                <View style={[styles.sheet, checkoutLayout && styles.sheetCheckout]}>
                    <View style={styles.header}>
                        <View style={styles.headerTop}>
                            <Pressable
                                onPress={goBack}
                                hitSlop={12}
                                accessibilityLabel={activeStep === 1 ? 'Close boost' : 'Back'}
                                style={styles.headerBack}
                            >
                                <Icon name="arrow-back" size={24} color="#FFFFFF" />
                            </Pressable>
                            <Text style={styles.title}>Boost post</Text>
                            <Text style={styles.stepCount}>{shownStep}/3</Text>
                        </View>
                        <View style={styles.progressTrack}>
                            <View style={[styles.progressFill, { width: `${(shownStep / 3) * 100}%` }]} />
                        </View>
                        <BoostWizardBottomSheet selectedPost={activePost} />
                    </View>

                    <View
                        collapsable={false}
                        style={[
                            styles.bodyStage,
                            styles.bodyStageFill,
                            lockedBodyHeight != null && { height: lockedBodyHeight },
                        ]}
                        onLayout={(event) => {
                            const { width, height } = event.nativeEvent.layout;
                            if (width > 0) {
                                stageWidthRef.current = width;
                                setStageWidth((prev) => (Math.abs(prev - width) < 1 ? prev : width));
                            }
                            if (incomingStep == null && height > 0) bodyHeightRef.current = height;
                        }}
                    >
                        <StageView
                            collapsable={false}
                            style={sliding
                                ? [
                                    styles.stepTrack,
                                    {
                                        width: pageWidth * pages.length,
                                        height: lockedBodyHeight ?? '100%',
                                        transform: [{ translateX: trackX }],
                                    },
                                ]
                                : styles.settledPage}
                        >
                        {pages.map((step) => {
                            return (
                                <View
                                    key={step}
                                    collapsable={false}
                                    style={sliding
                                        ? [styles.stepPage, { width: pageWidth, height: lockedBodyHeight ?? '100%' }]
                                        : styles.settledPage}
                                >
                                    <ScrollView
                                        style={styles.stepScrollFill}
                                        contentContainerStyle={[
                                            styles.bodyContent,
                                            step === 3 && styles.bodyContentCompact,
                                        ]}
                                        showsVerticalScrollIndicator={step !== 3}
                                        keyboardShouldPersistTaps="handled"
                                    >
                        {step === 1 && (
                            <View>
                                <Text style={styles.sectionKicker}>Goal</Text>
                                {goalOptions.map((option) => {
                                    const selected = selectedGoal === option.id;
                                    return (
                                        <Pressable
                                            key={option.id}
                                            style={styles.optionRow}
                                            onPress={() => setSelectedGoal(option.id)}
                                            accessibilityRole="radio"
                                            accessibilityState={{ selected }}
                                        >
                                            <Icon name={goalIcon(option.id)} size={22} color="#FFFFFF" />
                                            <View style={styles.optionBody}>
                                                <Text style={styles.optionTitle}>{option.label}</Text>
                                                <Text style={styles.optionMeta}>{option.detail}</Text>
                                            </View>
                                            <View style={[styles.radio, selected && styles.radioOn]}>
                                                {selected ? <View style={styles.radioDot} /> : null}
                                            </View>
                                        </Pressable>
                                    );
                                })}
                                {shortsRow}
                            </View>
                        )}

                        {step === 2 && (
                            <View>
                                <Text style={styles.sectionKicker}>Audience</Text>
                                <View style={styles.radiusBlock}>
                                    <Text style={styles.radiusValue}>{radiusKm} km</Text>
                                    <Text style={styles.optionMeta}>{derivedAudienceLabel}</Text>
                                    <Slider
                                        minimumValue={0.5}
                                        maximumValue={Math.max(25, Math.ceil(effectiveRegionalBoundary * 2))}
                                        step={0.5}
                                        value={Math.max(0.5, sliderRadiusKm)}
                                        onSlidingStart={() => setIsSliderDragging(true)}
                                        onValueChange={(value) => setSliderRadiusKm(Number(value))}
                                        onSlidingComplete={(value) => {
                                            commitSliderRadius(Number(value));
                                        }}
                                        minimumTrackTintColor="#FFFFFF"
                                        maximumTrackTintColor="rgba(255,255,255,0.18)"
                                        thumbTintColor="#FFFFFF"
                                    />
                                    <View style={styles.radiusNudge}>
                                        <Pressable style={styles.nudgeBtn} onPress={() => adjustRadius(-0.5)} accessibilityLabel="Decrease radius">
                                            <Icon name="remove" size={18} color="#FFFFFF" />
                                        </Pressable>
                                        <TextInput
                                            value={String(radiusKm)}
                                            keyboardType="numeric"
                                            onChangeText={(txt) => {
                                                const next = Number(txt);
                                                if (Number.isFinite(next) && next > 0) setRadiusKm(next);
                                            }}
                                            style={styles.radiusInput}
                                            placeholder="km"
                                            placeholderTextColor="#6B7280"
                                        />
                                        <Pressable style={styles.nudgeBtn} onPress={() => adjustRadius(0.5)} accessibilityLabel="Increase radius">
                                            <Icon name="add" size={18} color="#FFFFFF" />
                                        </Pressable>
                                    </View>
                                </View>
                                <Pressable
                                    style={styles.optionRow}
                                    onPress={() => setShowAdvancedBoundaries((prev) => !prev)}
                                >
                                    <Icon name="options-outline" size={22} color="#FFFFFF" />
                                    <View style={styles.optionBody}>
                                        <Text style={styles.optionTitle}>Advanced boundaries</Text>
                                        <Text style={styles.optionMeta}>
                                            Local {effectiveLocalBoundary} km · Regional {effectiveRegionalBoundary} km
                                        </Text>
                                    </View>
                                    <Icon
                                        name={showAdvancedBoundaries ? 'chevron-up' : 'chevron-down'}
                                        size={18}
                                        color="rgba(255,255,255,0.45)"
                                    />
                                </Pressable>
                                {showAdvancedBoundaries ? (
                                    <View style={styles.advancedBlock}>
                                        <TextInput
                                            value={String(effectiveLocalBoundary)}
                                            keyboardType="numeric"
                                            onChangeText={(txt) => {
                                                const next = Number(txt);
                                                if (Number.isFinite(next) && next > 0) setLocalBoundaryKm(next);
                                            }}
                                            style={styles.input}
                                            placeholder="Local boundary (km)"
                                            placeholderTextColor="#6B7280"
                                        />
                                        <TextInput
                                            value={String(effectiveRegionalBoundary)}
                                            keyboardType="numeric"
                                            onChangeText={(txt) => {
                                                const next = Number(txt);
                                                if (Number.isFinite(next) && next > 0) setRegionalBoundaryKm(next);
                                            }}
                                            style={styles.input}
                                            placeholder="Regional boundary (km)"
                                            placeholderTextColor="#6B7280"
                                        />
                                    </View>
                                ) : null}
                                {shortsRow}
                            </View>
                        )}

                        {step === 3 && (
                            <View>
                                <Text style={styles.sectionKicker}>Duration</Text>
                                <View style={styles.durationPills}>
                                    {durationOptions.map((opt) => {
                                        const active = selectedDuration === opt.hours;
                                        return (
                                            <Pressable
                                                key={opt.hours}
                                                style={[styles.durationPill, active && styles.durationPillOn]}
                                                onPress={() => setSelectedDuration(opt.hours)}
                                            >
                                                <Text style={[styles.durationPillText, active && styles.durationPillTextOn]}>
                                                    {opt.label}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                                {checkoutAction === 'create' ? (
                                    <View>
                                        <Text style={styles.sectionKicker}>Goal</Text>
                                        <View style={styles.durationPills}>
                                            {goalOptions.map((option) => {
                                                const selected = selectedGoal === option.id;
                                                return (
                                                    <Pressable
                                                        key={option.id}
                                                        style={[styles.durationPill, selected && styles.durationPillOn]}
                                                        onPress={() => setSelectedGoal(option.id)}
                                                    >
                                                        <Text style={[styles.durationPillText, selected && styles.durationPillTextOn]}>
                                                            {option.label}
                                                        </Text>
                                                    </Pressable>
                                                );
                                            })}
                                        </View>
                                    </View>
                                ) : null}
                                <Pressable
                                    style={styles.optionRow}
                                    onPress={() => setShowPricingDetails((prev) => !prev)}
                                >
                                    <Icon name="receipt-outline" size={22} color="#FFFFFF" />
                                    <View style={styles.optionBody}>
                                        <Text style={styles.optionTitle}>Pricing details</Text>
                                        <Text style={styles.optionMeta}>
                                            {estimatedReach} · {selectedDurationMeta.label}
                                        </Text>
                                    </View>
                                    <Icon
                                        name={showPricingDetails ? 'chevron-up' : 'chevron-down'}
                                        size={18}
                                        color="rgba(255,255,255,0.45)"
                                    />
                                </Pressable>
                                {showPricingDetails ? (
                                    <View style={styles.priceTable}>
                                        <View style={styles.priceRow}>
                                            <Text style={styles.priceHead}>Length</Text>
                                            <Text style={styles.priceHead}>Per person</Text>
                                            <Text style={[styles.priceHead, styles.priceTotal]}>Total</Text>
                                        </View>
                                        {durationOptions.map((opt) => {
                                            const active = selectedDuration === opt.hours;
                                            const rowAudience = eligibleUsersCount == null
                                                ? null
                                                : boostQuoteCents(eligibleUsersCount, opt.multiplier, 'stripe');
                                            const rowCents = rowAudience == null
                                                ? null
                                                : boostTotalCents(rowAudience, placements);
                                            return (
                                                <Pressable
                                                    key={opt.hours}
                                                    style={[styles.priceRow, active && styles.priceRowActive]}
                                                    onPress={() => setSelectedDuration(opt.hours)}
                                                >
                                                    <Text style={[styles.priceCell, active && styles.priceCellActive]}>{opt.label}</Text>
                                                    <Text style={[styles.priceCell, active && styles.priceCellActive]}>
                                                        €{(BOOST_UNIT_PRICE_EUR.stripe * opt.multiplier).toFixed(4)}
                                                    </Text>
                                                    <Text style={[styles.priceCell, styles.priceTotal, active && styles.priceCellActive]}>
                                                        {rowCents == null ? '--' : `€${(rowCents / 100).toFixed(2)}`}
                                                    </Text>
                                                </Pressable>
                                            );
                                        })}
                                        {stripeMinimumApplied ? (
                                            <Text style={styles.footerMuted}>Card payments start at €0.50.</Text>
                                        ) : null}
                                    </View>
                                ) : null}
                                {shortsRow}
                            </View>
                        )}
                                    </ScrollView>
                                </View>
                            );
                        })}
                        </StageView>
                    </View>

                    <View style={[styles.footer, { paddingBottom: Math.max(12, bottomInset + 8) }]}>
                        {estimateLoading ? (
                            <Text style={styles.footerMuted}>Calculating audience...</Text>
                        ) : null}
                        {!!estimateError && <Text style={styles.errorText}>{estimateError}</Text>}
                        {!!payError && <Text style={styles.errorText}>{payError}</Text>}
                        {!!payNotice && <Text style={styles.footerMuted}>{payNotice}</Text>}

                        <View style={styles.actions}>
                            <View style={styles.totalBlock}>
                                <Text style={styles.totalLabel}>Total</Text>
                                <Text style={styles.totalValue}>{totalLabel}</Text>
                            </View>
                            {activeStep > 1 ? (
                                <Pressable style={styles.navBtn} onPress={goBack}>
                                    <Text style={styles.navBtnText}>Back</Text>
                                </Pressable>
                            ) : null}
                            {activeStep < 3 ? (
                                <Pressable style={styles.nextBtn} onPress={goForward}>
                                    <Text style={styles.nextBtnText}>Next</Text>
                                </Pressable>
                            ) : (
                                <Pressable
                                    style={[
                                        styles.stripePayBtn,
                                        (!canContinue || isProcessing) && styles.primaryBtnDisabled,
                                    ]}
                                    disabled={!canContinue || isProcessing}
                                    onPress={() => { void handleContinueToPayment(); }}
                                >
                                    {isProcessing ? (
                                        <ActivityIndicator color="#000000" />
                                    ) : (
                                        <Text style={styles.stripePayText} numberOfLines={1}>
                                            {checkoutAction === 'extend' ? 'Extend' : 'Pay with Stripe'}
                                        </Text>
                                    )}
                                </Pressable>
                            )}
                        </View>
                    </View>
                </View>
            </View>
            )}
            </BoostModalSafeArea>
          </SafeAreaProvider>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.72)',
        justifyContent: 'flex-end',
    },
    sheet: {
        height: '92%',
        backgroundColor: '#000000',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
    },
    sheetCheckout: { height: '92%' },
    header: {
        flexShrink: 0,
        paddingHorizontal: 16,
        paddingTop: 10,
        paddingBottom: 8,
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    headerBack: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    title: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        marginLeft: 4,
    },
    stepCount: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
        fontWeight: '600',
    },
    progressTrack: {
        height: 3,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.12)',
        overflow: 'hidden',
        marginTop: 4,
    },
    progressFill: {
        height: '100%',
        backgroundColor: '#FFFFFF',
        borderRadius: 2,
    },
    bodyStage: {
        overflow: 'hidden',
        position: 'relative',
        backgroundColor: '#000000',
    },
    bodyStageFill: { flex: 1, minHeight: 0 },
    stepTrack: {
        position: 'absolute',
        top: 0,
        left: 0,
        flexDirection: 'row',
    },
    stepPage: { height: '100%' },
    settledPage: { flex: 1, minHeight: 0 },
    stepScrollFill: { flex: 1 },
    bodyContent: { paddingBottom: 16 },
    bodyContentCompact: { paddingBottom: 16, flexGrow: 1 },
    sectionKicker: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '600',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 4,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 12,
        minHeight: 56,
    },
    optionBody: { flex: 1, minWidth: 0 },
    optionTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '500',
    },
    optionMeta: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        marginTop: 2,
    },
    radio: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    radioOn: { borderColor: '#FFFFFF' },
    radioDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: '#FFFFFF',
    },
    toggle: {
        width: 44,
        height: 26,
        borderRadius: 13,
        backgroundColor: '#2A2A2C',
        padding: 3,
        justifyContent: 'center',
    },
    toggleOn: { backgroundColor: '#22C55E' },
    toggleKnob: {
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
    },
    toggleKnobOn: {
        alignSelf: 'flex-end',
        backgroundColor: '#FFFFFF',
    },
    radiusBlock: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 8,
        gap: 6,
    },
    radiusValue: {
        color: '#FFFFFF',
        fontSize: 28,
        fontWeight: '700',
    },
    radiusNudge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 4,
    },
    nudgeBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#2A2A2C',
        alignItems: 'center',
        justifyContent: 'center',
    },
    radiusInput: {
        flex: 1,
        height: 40,
        borderRadius: 12,
        backgroundColor: '#1C1C1E',
        color: '#FFFFFF',
        textAlign: 'center',
        fontSize: 16,
        fontWeight: '600',
    },
    advancedBlock: {
        paddingHorizontal: 16,
        gap: 8,
        paddingBottom: 8,
    },
    input: {
        backgroundColor: '#1C1C1E',
        color: '#FFFFFF',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 12,
        fontSize: 15,
    },
    durationPills: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 8,
    },
    durationPill: {
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 16,
        backgroundColor: '#2A2A2C',
    },
    durationPillOn: { backgroundColor: '#FFFFFF' },
    durationPillText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    durationPillTextOn: { color: '#111111' },
    priceTable: {
        marginHorizontal: 16,
        marginBottom: 8,
        padding: 10,
        borderRadius: 12,
        backgroundColor: '#1C1C1E',
        gap: 4,
    },
    priceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 6,
        paddingHorizontal: 4,
        borderRadius: 8,
    },
    priceRowActive: { backgroundColor: 'rgba(255,255,255,0.08)' },
    priceHead: { flex: 1, color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '700' },
    priceCell: { flex: 1, color: '#E5E7EB', fontSize: 12 },
    priceCellActive: { color: '#FFFFFF', fontWeight: '700' },
    priceTotal: { textAlign: 'right' },
    footer: {
        flexShrink: 0,
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: '#000000',
        gap: 6,
    },
    footerMuted: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
    errorText: { color: '#FCA5A5', fontSize: 12 },
    actions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    totalBlock: { minWidth: 72 },
    totalLabel: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: 11,
        fontWeight: '600',
    },
    totalValue: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
    },
    navBtn: {
        minHeight: 48,
        paddingHorizontal: 16,
        borderRadius: 12,
        backgroundColor: '#2A2A2C',
        alignItems: 'center',
        justifyContent: 'center',
    },
    navBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
    nextBtn: {
        flex: 1,
        minHeight: 48,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
    nextBtnText: { color: '#111111', fontSize: 16, fontWeight: '700' },
    stripePayBtn: {
        flex: 1,
        minHeight: 48,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 12,
    },
    stripePayText: {
        color: '#111111',
        fontSize: 16,
        fontWeight: '700',
    },
    primaryBtnDisabled: { opacity: 0.45 },
});
