import React, { useEffect, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    TouchableOpacity,
    ScrollView,
    Modal,
    Platform,
    Linking,
    Keyboard,
    KeyboardAvoidingView,
    Animated,
    type KeyboardEvent,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import {
    glassPanel,
    SCREEN_CANVAS_BASE,
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import * as ImagePicker from 'react-native-image-picker';
import { launchNativeCamera } from '../utils/launchNativeCamera';
import { trackPickerCallback } from '../utils/discoverReentryGuard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/Auth';
import { loginUser, registerUser, checkSignupAvailability, mapLaravelUserToAppFields, requestPasswordResetCode, resetPasswordWithCode } from '../api/client';
import { persistAuthToken } from '../utils/authTokenBridge';
import { resetRootToScreen, rootNavigationRef } from '../navigation/rootNavigationRef';
import { buildGazetteerHandle, businessUsernameFromName, sanitizeSignupUsernameInput, validateSignupUsername } from '../utils/gazetteerHandle';
import { signupPasswordIssue } from '../utils/signupPassword';
import { normalizeStoredAccountType, VERIFIED_CHECK_PATH, VERIFIED_SEAL_PATH } from '../utils/verifiedBadge';
import { clearLaravelUnreachable } from '../config/runtimeEnv';
import Avatar from '../components/Avatar';
import PlaceAutocompleteField from '../components/PlaceAutocompleteField.native';
import GazetteerMenuSheet from '../components/GazetteerMenuSheet.native';
import type { LocationSuggestion } from '../api/locations';
import { geocodeLocation } from '../api/locations';
import { parsedPlaceFeedFromSuggestion, signupFeedTierRows } from '../utils/placeFeedLevels';
import { normalizeCountryFlagInput } from '../utils/countryFlag';
import {
    ensureCameraPermission,
    ensureGalleryMediaPermission,
} from '../utils/galleryMediaPermissionsNative';
import { PASSPORT_PALETTE } from '../utils/discoverAmbientPalette';
import { ox } from '../constants/nativeOpticalScale';

type AuthMode = 'signup' | 'login';

function resolveAuthMode(raw: unknown): AuthMode {
    return raw === 'login' ? 'login' : 'signup';
}

const INVITE_HANDLE_KEY = 'clips:inviteHandle';

function normalizeSignupPassword(value: string): string {
    return String(value || '')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\r\n/g, '\n')
        .trim();
}

function parseInviteFromUrl(url: string | null | undefined): string {
    if (!url) return '';
    try {
        const queryIndex = url.indexOf('?');
        if (queryIndex >= 0) {
            const params = new URLSearchParams(url.slice(queryIndex + 1));
            const fromQuery = String(params.get('invite') || '').replace(/^@/, '').trim();
            if (fromQuery) return fromQuery;
        }
        const pathMatch = url.match(/\/invite\/([^/?#]+)/);
        if (pathMatch?.[1]) {
            return decodeURIComponent(pathMatch[1]).replace(/^@/, '').trim();
        }
    } catch {
        return '';
    }
    return '';
}

const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

const MIN_AGE = 13;

type SignupAccountChoice = 'personal' | 'business' | 'general';

const SIGNUP_ACCOUNT_OPTIONS: Array<{
    type: SignupAccountChoice;
    title: string;
    subtitle: string;
    accent: string;
}> = [
    {
        type: 'personal',
        title: 'Creator',
        subtitle: 'Share videos, stories & build a following',
        accent: '#FFFFFF',
    },
    {
        type: 'business',
        title: 'Business',
        subtitle: 'Promote your venue, brand or local spot',
        accent: '#3B82F6',
    },
    {
        type: 'general',
        title: 'General',
        subtitle: "Explore places & post what's happening",
        accent: '#FF5B7F',
    },
];

function SignupAccountTick({ type, size }: { type: SignupAccountChoice; size: number }) {
    const fill = type === 'business' ? '#3B82F6' : type === 'general' ? '#FF5B7F' : '#FFFFFF';
    const check = type === 'personal' ? '#0F172A' : '#FFFFFF';
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
            <Path d={VERIFIED_SEAL_PATH} fill={fill} />
            <Path d={VERIFIED_CHECK_PATH} fill={check} />
        </Svg>
    );
}

function SignupAccountPill({
    title,
    subtitle,
    accent,
    type,
    selected,
    dimmed,
    onPress,
}: {
    title: string;
    subtitle: string;
    accent: string;
    type: SignupAccountChoice;
    selected: boolean;
    dimmed: boolean;
    onPress: () => void;
}) {
    const tickScale = useRef(new Animated.Value(1)).current;
    const fade = useRef(new Animated.Value(1)).current;
    const wasSelected = useRef(false);

    useEffect(() => {
        if (selected && !wasSelected.current) {
            tickScale.setValue(0.6);
            Animated.sequence([
                Animated.spring(tickScale, {
                    toValue: 1.18,
                    friction: 5,
                    tension: 180,
                    useNativeDriver: true,
                }),
                Animated.spring(tickScale, {
                    toValue: 1,
                    friction: 6,
                    tension: 140,
                    useNativeDriver: true,
                }),
            ]).start();
        }
        wasSelected.current = selected;
    }, [selected, tickScale]);

    useEffect(() => {
        Animated.timing(fade, {
            toValue: dimmed ? 0.55 : 1,
            duration: 180,
            useNativeDriver: true,
        }).start();
    }, [dimmed, fade]);

    return (
        <Animated.View style={{ opacity: fade }}>
            <TouchableOpacity
                activeOpacity={0.88}
                onPress={onPress}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[
                    styles.accountTypePill,
                    selected && {
                        borderColor: accent,
                        backgroundColor: type === 'personal' ? 'rgba(255,255,255,0.10)' : `${accent}29`,
                    },
                ]}
            >
                <Animated.View style={{ transform: [{ scale: tickScale }] }}>
                    <SignupAccountTick type={type} size={30} />
                </Animated.View>
                <View style={styles.accountTypeCopy}>
                    <Text style={styles.accountTypeTitle}>{title}</Text>
                    <Text style={styles.accountTypeSubtitle} numberOfLines={1}>
                        {subtitle}
                    </Text>
                </View>
                <View
                    style={[
                        styles.accountTypeRadio,
                        selected && { borderColor: accent, backgroundColor: accent },
                    ]}
                >
                    {selected ? (
                        <Icon name="checkmark" size={14} color={type === 'personal' ? '#0B0B0E' : '#FFFFFF'} />
                    ) : null}
                </View>
            </TouchableOpacity>
        </Animated.View>
    );
}

export default function LoginScreen({ navigation, route }: any) {
    const { login } = useAuth();
    const [mode, setMode] = useState<AuthMode>(() => resolveAuthMode(route?.params?.mode));
    const [step, setStep] = useState(1);
    const [busy, setBusy] = useState(false);
    const [errorText, setErrorText] = useState('');
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [loginEmail, setLoginEmail] = useState('');
    const [loginPassword, setLoginPassword] = useState('');
    const [showLoginPassword, setShowLoginPassword] = useState(false);
    const [showSignupPassword, setShowSignupPassword] = useState(false);
    const [showSignupConfirmPassword, setShowSignupConfirmPassword] = useState(false);
    const [inviteHandle, setInviteHandle] = useState(() =>
        String(route?.params?.invite || '').replace(/^@/, '').trim()
    );
    const [forgotOpen, setForgotOpen] = useState(false);
    const [forgotStep, setForgotStep] = useState<1 | 2>(1);
    const [forgotEmail, setForgotEmail] = useState('');
    const [forgotCode, setForgotCode] = useState('');
    const [forgotDebugCode, setForgotDebugCode] = useState('');
    const [forgotPassword, setForgotPassword] = useState('');
    const [forgotConfirm, setForgotConfirm] = useState('');
    const [forgotBusy, setForgotBusy] = useState(false);
    const [forgotError, setForgotError] = useState('');

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [accountType, setAccountType] = useState<'personal' | 'business' | 'general' | ''>('');
    const nextScale = useRef(new Animated.Value(1)).current;
    const confirmOpacity = useRef(new Animated.Value(0)).current;
    const confirmShift = useRef(new Animated.Value(8)).current;
    const revealedAccountType = useRef(false);
    useEffect(() => {
        if (accountType && !revealedAccountType.current) {
            revealedAccountType.current = true;
            nextScale.setValue(0.92);
            Animated.spring(nextScale, {
                toValue: 1,
                friction: 6,
                tension: 160,
                useNativeDriver: true,
            }).start();
            Animated.parallel([
                Animated.timing(confirmOpacity, {
                    toValue: 1,
                    duration: 220,
                    useNativeDriver: true,
                }),
                Animated.spring(confirmShift, {
                    toValue: 0,
                    friction: 7,
                    tension: 120,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [accountType, confirmOpacity, confirmShift, nextScale]);
    const [businessAddress, setBusinessAddress] = useState('');
    const [businessLatitude, setBusinessLatitude] = useState<number | null>(null);
    const [businessLongitude, setBusinessLongitude] = useState<number | null>(null);

    const [name, setName] = useState('');
    const [username, setUsername] = useState('');
    const [local, setLocal] = useState('');
    const [regional, setRegional] = useState('');
    const [national, setNational] = useState('');
    const [homeLocationQuery, setHomeLocationQuery] = useState('');
    const [locationEntryMode, setLocationEntryMode] = useState<'search' | 'manual'>('search');
    const [showManualPlace, setShowManualPlace] = useState(false);
    const [birthMonth, setBirthMonth] = useState('');
    const [birthDay, setBirthDay] = useState('');
    const [birthYear, setBirthYear] = useState('');
    const [monthMenuOpen, setMonthMenuOpen] = useState(false);

    const [profilePicture, setProfilePicture] = useState<string | null>(null);
    const [photoSourceMenuOpen, setPhotoSourceMenuOpen] = useState(false);

    const getFieldError = (key: string) => fieldErrors[key] || '';

    useEffect(() => {
        // A prior feed/upload failure can mark Laravel unreachable for the JS session.
        clearLaravelUnreachable();
    }, []);

    const [keyboardPad, setKeyboardPad] = useState(0);
    const signupDockRef = useRef<View>(null);
    useEffect(() => {
        if (Platform.OS !== 'android') return;
        const onShow = (e: KeyboardEvent) => {
            const keyboardTop = e.endCoordinates?.screenY;
            const dock = signupDockRef.current;
            if (keyboardTop == null || !dock) {
                setKeyboardPad(e.endCoordinates?.height ?? 0);
                return;
            }
            dock.measureInWindow((_x, y, _width, height) => {
                const overlap = y + height - keyboardTop;
                if (Math.abs(overlap) < 2) return;
                setKeyboardPad((current) => Math.max(0, current + overlap));
            });
        };
        const onHide = () => setKeyboardPad(0);
        const showSub = Keyboard.addListener('keyboardDidShow', onShow);
        const hideSub = Keyboard.addListener('keyboardDidHide', onHide);
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    useEffect(() => {
        const nextMode = resolveAuthMode(route?.params?.mode);
        setMode(nextMode);
        if (nextMode === 'signup') setStep(1);
        setErrorText('');
        setFieldErrors({});
    }, [route?.params?.mode]);

    useEffect(() => {
        const fromRoute = String(route?.params?.invite || '').replace(/^@/, '').trim();
        if (fromRoute) {
            setInviteHandle(fromRoute);
            void AsyncStorage.setItem(INVITE_HANDLE_KEY, fromRoute);
            return;
        }
        let cancelled = false;
        const apply = (value: string) => {
            const next = String(value || '').replace(/^@/, '').trim();
            if (!next || cancelled) return;
            setInviteHandle(next);
            void AsyncStorage.setItem(INVITE_HANDLE_KEY, next);
        };
        void AsyncStorage.getItem(INVITE_HANDLE_KEY).then((stored) => {
            if (stored) apply(stored);
        });
        void Linking.getInitialURL().then((url) => apply(parseInviteFromUrl(url)));
        const sub = Linking.addEventListener('url', ({ url }) => apply(parseInviteFromUrl(url)));
        return () => {
            cancelled = true;
            sub.remove();
        };
    }, [route?.params?.invite]);

    const goToFeed = () => {
        // Prefer a root reset so Login is not left under MainTabs (back → blank auth).
        // Fall back if the helper is missing/unready so login never throws "undefined is not a function".
        if (typeof resetRootToScreen === 'function' && rootNavigationRef.isReady()) {
            resetRootToScreen('Discover');
            return;
        }
        navigation.replace('Discover');
    };

    const enterLiveSession = async (nextUser: any) => {
        try {
            login(nextUser);
        } catch (sessionErr: any) {
            setErrorText(String(sessionErr?.message || 'Could not start session. Try login again.'));
            setBusy(false);
            return;
        }
        try {
            const { isMockMode } = await import('../api/apiMode');
            if (!isMockMode()) {
                void import('../api/postsStorage.native')
                    .then((m) => m.clearCorruptPostsStorageNative())
                    .catch(() => {});
            }
        } catch {
            /* ignore */
        }
        setBusy(false);
        goToFeed();
    };

    const switchMode = (next: AuthMode) => {
        setMode(next);
        setStep(1);
        setErrorText('');
        setFieldErrors({});
        navigation.setParams?.({ mode: next });
    };

    const isBusinessAccount = accountType === 'business';
    const signupScreens = isBusinessAccount
        ? (['type', 'email', 'password', 'name', 'birthday', 'place', 'photo'] as const)
        : (['type', 'email', 'password', 'name', 'birthday', 'place', 'username', 'photo'] as const);
    const signupScreen = signupScreens[Math.min(Math.max(step, 1), signupScreens.length) - 1];
    const nameFieldLabel = isBusinessAccount ? 'Business name' : 'Full name';
    const signupStepTitle =
        signupScreen === 'type'
            ? 'Create your account'
            : signupScreen === 'email'
              ? 'Email'
              : signupScreen === 'password'
                ? 'Password'
                : signupScreen === 'name'
                  ? nameFieldLabel
                  : signupScreen === 'birthday'
                    ? 'Date of birth'
                    : signupScreen === 'place'
                      ? isBusinessAccount
                          ? 'Where is the business?'
                          : 'Customise your location feeds'
                      : signupScreen === 'username'
                        ? 'Username'
                        : 'Add a photo';

    function getAgeFromBirthday(): number | null {
        const m = parseInt(birthMonth, 10);
        const d = parseInt(birthDay, 10);
        const y = parseInt(birthYear, 10);
        if (!m || !d || !y || m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > new Date().getFullYear()) return null;
        const today = new Date();
        const birth = new Date(y, m - 1, d);
        if (birth > today) return null;
        let age = today.getFullYear() - birth.getFullYear();
        const mDiff = today.getMonth() - birth.getMonth();
        if (mDiff < 0 || (mDiff === 0 && today.getDate() < birth.getDate())) age--;
        return age;
    }

    const homeLocationComplete = Boolean(local && regional && national);
    const birthdateComplete = (() => {
        const age = getAgeFromBirthday();
        return age !== null && age >= MIN_AGE;
    })();
    const passwordNorm = normalizeSignupPassword(password);
    const confirmPasswordNorm = normalizeSignupPassword(confirmPassword);
    const passwordsMatch = passwordNorm.length >= 8 && passwordNorm === confirmPasswordNorm;
    const step1CanContinue = Boolean(accountType && email.trim() && passwordsMatch);
    const step1MissingHints = (() => {
        const missing: string[] = [];
        if (!accountType) missing.push('account type');
        if (!email.trim()) missing.push('email');
        if (passwordNorm.length < 8) missing.push('password (8+)');
        else if (!confirmPasswordNorm || passwordNorm !== confirmPasswordNorm) missing.push('matching confirm password');
        return missing;
    })();
    const businessUsername = businessUsernameFromName(name);
    const signupUsername = isBusinessAccount ? businessUsername : sanitizeSignupUsernameInput(username);
    const signupUsernameError = isBusinessAccount
        ? name.trim() && businessUsername.length < 3
            ? 'Use a business name with at least 3 letters or numbers. That is the name people see.'
            : null
        : validateSignupUsername(username);
    const step2CanContinue = Boolean(name.trim() && !signupUsernameError && birthdateComplete);
    const step2MissingHints = (() => {
        const missing: string[] = [];
        if (!name.trim()) missing.push(isBusinessAccount ? 'business name' : 'full name');
        if (signupUsernameError) missing.push(isBusinessAccount ? 'business name (3+ letters)' : 'username (one word, 3+)');
        if (!birthdateComplete) {
            missing.push(isBusinessAccount ? 'owner date of birth (13+)' : 'date of birth (13+)');
        }
        return missing;
    })();
    const step3CanContinue = homeLocationComplete;
    const step3MissingHints = homeLocationComplete
        ? []
        : [isBusinessAccount ? 'business location' : 'home location'];
    const usernameForHandle = signupUsername || (isBusinessAccount ? 'business' : 'you');
    const handlePreview = regional
        ? buildGazetteerHandle(usernameForHandle, regional)
        : buildGazetteerHandle(usernameForHandle, 'yourregion');

    function applyHomeLocation(suggestion: LocationSuggestion) {
        const parsed = parsedPlaceFeedFromSuggestion(suggestion);
        setLocal(parsed.local);
        setRegional(parsed.regional);
        setNational(parsed.national);
        setHomeLocationQuery(parsed.fullName || suggestion.name);
    }

    async function applyBusinessAddress(suggestion: LocationSuggestion) {
        const label = String(
            suggestion.formatted_address || suggestion.display_name || suggestion.name || '',
        ).trim();
        let lat = typeof suggestion.latitude === 'number' ? suggestion.latitude : null;
        let lng = typeof suggestion.longitude === 'number' ? suggestion.longitude : null;
        let address = label;
        if ((lat == null || lng == null) && (suggestion.place_id || label)) {
            const geo = await geocodeLocation({ placeId: suggestion.place_id, q: label });
            if (geo) {
                lat = geo.latitude;
                lng = geo.longitude;
                address = String(geo.formatted_address || geo.label || address).trim();
            }
        }
        setBusinessAddress(address);
        setBusinessLatitude(lat);
        setBusinessLongitude(lng);
    }

    function clearHomeLocation() {
        setLocal('');
        setRegional('');
        setNational('');
        setHomeLocationQuery('');
        setShowManualPlace(false);
    }

    function switchLocationEntryMode(next: 'search' | 'manual') {
        setLocationEntryMode(next);
        setFieldErrors((prev) => {
            if (!prev.homeLocation) return prev;
            const { homeLocation: _removed, ...rest } = prev;
            return rest;
        });
    }

    const LOCAL_REGISTRATIONS_KEY = 'gazetteer_local_registrations_rn';

    const getLocalRegistrations = async (): Promise<Record<string, { password: string; userData: any }>> => {
        try {
            const raw = await AsyncStorage.getItem(LOCAL_REGISTRATIONS_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    };

    const saveLocalRegistration = async (emailValue: string, passwordValue: string, userData: any) => {
        const next = await getLocalRegistrations();
        next[String(emailValue || '').trim().toLowerCase()] = { password: passwordValue, userData };
        await AsyncStorage.setItem(LOCAL_REGISTRATIONS_KEY, JSON.stringify(next));
    };

    /** Match a device-cached signup by email, handle, or username + password. */
    const findLocalRegistration = async (
        identifier: string,
        passwordValue: string,
    ): Promise<{ password: string; userData: any } | null> => {
        const reg = await getLocalRegistrations();
        const key = identifier.trim().toLowerCase().replace(/^@/, '');
        if (!key) return null;
        const direct = reg[key];
        if (direct && direct.password === passwordValue) return direct;
        for (const [storedKey, record] of Object.entries(reg)) {
            if (!record || record.password !== passwordValue) continue;
            const u = record.userData || {};
            const email = String(u.email || storedKey || '')
                .trim()
                .toLowerCase();
            const handle = String(u.handle || '')
                .trim()
                .toLowerCase()
                .replace(/^@/, '');
            const username = String(u.username || '')
                .trim()
                .toLowerCase();
            if (key === email || key === handle || key === username) return record;
        }
        return null;
    };

    /** After a DB wipe, recreate a previously signed-up account onto Laravel. */
    const migrateLocalRegistrationToLaravel = async (
        identifier: string,
        passwordValue: string,
    ): Promise<boolean> => {
        const localRecord = await findLocalRegistration(identifier, passwordValue);
        if (!localRecord) return false;
        const u = localRecord.userData || {};
        const email = String(u.email || identifier).trim();
        if (!email || !email.includes('@') || email.toLowerCase().endsWith('@unknown')) {
            // Need a real email for Laravel register; handle-only cache cannot recreate.
            return false;
        }
        const displayName = String(u.name || email.split('@')[0] || 'User');
        const handle = String(
            u.handle ||
                buildGazetteerHandle(displayName, String(u.regional || u.local || 'Unknown')),
        );
        const apiResponse = await registerUser({
            username: String(handle.split('@')[0] || email.split('@')[0] || 'user').replace(
                /[^a-zA-Z0-9_]/g,
                '_',
            ),
            email,
            password: passwordValue,
            displayName,
            handle,
            locationLocal: String(u.local || ''),
            locationRegional: String(u.regional || ''),
            locationNational: String(u.national || ''),
            accountType: normalizeStoredAccountType(u.accountType) || 'personal',
            isBusiness: u.accountType === 'business',
        });
        if (apiResponse?.token) {
            await persistAuthToken(apiResponse.token);
        }
        const mapped = mapLaravelUserToAppFields(apiResponse?.user || {});
        await enterLiveSession({
            name: String(mapped.name || displayName),
            email,
            password: '',
            local: String(mapped.local || u.local || ''),
            regional: String(mapped.regional || u.regional || ''),
            national: String(mapped.national || u.national || ''),
            handle: String(mapped.handle || handle),
            countryFlag: String(mapped.countryFlag || u.countryFlag || ''),
            id: mapped.id || u.id,
            // Prefer server photo only — local registration blobs can be another person.
            avatarUrl: mapped.avatarUrl,
            bio: mapped.bio || u.bio,
            socialLinks: mapped.socialLinks || u.socialLinks,
            placesTraveled: mapped.placesTraveled || u.placesTraveled,
            accountType: mapped.accountType || u.accountType,
            is_private: mapped.is_private ?? u.is_private,
        });
        await saveLocalRegistration(email, passwordValue, {
            ...u,
            ...mapped,
            email,
            handle: mapped.handle || handle,
            password: '',
        });
        return true;
    };

    const sessionUserFromApi = (apiUser: Record<string, unknown>, fallbackEmail: string) => {
        const mapped = mapLaravelUserToAppFields(apiUser);
        const fallbackName = String(mapped.name || fallbackEmail.split('@')[0] || 'User');
        return {
            name: fallbackName,
            email: String(mapped.email || fallbackEmail).trim(),
            password: '',
            local: String(mapped.local || ''),
            regional: String(mapped.regional || ''),
            national: String(mapped.national || ''),
            handle: String(mapped.handle || `${fallbackName}@Unknown`),
            countryFlag: String(mapped.countryFlag || ''),
            id: mapped.id,
            avatarUrl: mapped.avatarUrl,
            bio: mapped.bio,
            socialLinks: mapped.socialLinks,
            placesTraveled: mapped.placesTraveled,
            accountType: mapped.accountType,
            is_private: mapped.is_private,
        };
    };

    const handleForgotSendCode = async () => {
        setForgotError('');
        const identifier = forgotEmail.trim();
        if (!identifier) {
            setForgotError('Enter your email or handle.');
            return;
        }
        setForgotBusy(true);
        try {
            const res = await requestPasswordResetCode(identifier);
            setForgotDebugCode(String(res.debug_code || ''));
            if (res.debug_code) {
                setForgotCode(String(res.debug_code));
            }
            setForgotStep(2);
        } catch (err: any) {
            const msg = String(err?.message || 'Could not send code');
            const isConnection =
                err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
            setForgotError(
                isConnection
                    ? 'Cannot reach the server. Check Laravel is running.'
                    : msg,
            );
        } finally {
            setForgotBusy(false);
        }
    };

    const handleForgotSubmit = async () => {
        setForgotError('');
        const identifier = forgotEmail.trim();
        const code = forgotCode.replace(/\D/g, '');
        if (!identifier) {
            setForgotError('Enter your email or handle.');
            return;
        }
        if (code.length !== 6) {
            setForgotError('Enter the 6-digit code.');
            return;
        }
        if (forgotPassword.length < 8) {
            setForgotError('New password must be at least 8 characters.');
            return;
        }
        if (forgotPassword !== forgotConfirm) {
            setForgotError('Passwords do not match.');
            return;
        }
        setForgotBusy(true);
        try {
            const response = await resetPasswordWithCode(identifier, code, forgotPassword);
            if (response?.token) {
                await persistAuthToken(response.token);
            }
            await saveLocalRegistration(
                String(response.user?.email || identifier),
                forgotPassword,
                sessionUserFromApi(response.user || {}, identifier),
            );
            setForgotOpen(false);
            setLoginEmail(identifier);
            setLoginPassword(forgotPassword);
            await enterLiveSession(sessionUserFromApi(response.user || {}, identifier));
        } catch (err: any) {
            const msg = String(err?.message || 'Could not reset password');
            const isConnection =
                err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
            setForgotError(
                isConnection
                    ? 'Cannot reach the server. Check Laravel is running.'
                    : msg,
            );
        } finally {
            setForgotBusy(false);
        }
    };

    const handleLoginSubmit = async () => {
        setErrorText('');
        setFieldErrors({});
        const nextErrors: Record<string, string> = {};
        if (!loginEmail || !loginPassword) {
            if (!loginEmail) nextErrors.loginEmail = 'Email or handle is required.';
            if (!loginPassword) nextErrors.loginPassword = 'Password is required.';
        }
        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setErrorText('Please fix the highlighted fields.');
            return;
        }
        setBusy(true);
        try {
            const response = await loginUser(loginEmail.trim(), loginPassword);
            if (response?.token) {
                await persistAuthToken(response.token);
            }
            const apiUser = response?.user || {};
            await enterLiveSession(sessionUserFromApi(apiUser, loginEmail.trim()));
            return;
        } catch (err: any) {
            // Live Laravel mode: do not silently log in without a Sanctum token (create/upload → 401).
            const { isMockMode } = await import('../api/apiMode');
            if (!isMockMode()) {
                clearLaravelUnreachable();
                const msg = String(err?.message || 'Login failed');
                const isConnection =
                    err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
                if (isConnection) {
                    setErrorText('Cannot reach the server. Check Laravel is running and try again.');
                    setBusy(false);
                    return;
                }

                // Fresh DB / wiped SQLite: recreate from device-cached signup before showing Invalid.
                const isAuthReject =
                    err?.status === 401 ||
                    err?.status === 404 ||
                    msg.toLowerCase().includes('invalid');
                if (isAuthReject) {
                    try {
                        if (await migrateLocalRegistrationToLaravel(loginEmail.trim(), loginPassword)) {
                            return;
                        }
                    } catch (migrateErr: any) {
                        const migrateMsg = String(migrateErr?.message || '');
                        if (
                            migrateMsg.toLowerCase().includes('email') ||
                            migrateMsg.toLowerCase().includes('handle') ||
                            migrateMsg.includes('unique')
                        ) {
                            setErrorText(
                                'That account could not be restored automatically. Sign up again with the same email, or use barry@cork / password123.',
                            );
                            setBusy(false);
                            return;
                        }
                    }
                    setErrorText(
                        'Invalid email or password. After the local DB reset, only reseeded accounts work until you Sign up again — or try barry@cork / password123.',
                    );
                    setBusy(false);
                    return;
                }

                setErrorText(msg);
                setBusy(false);
                return;
            }
            // Mock mode: fall through to local registration store
        }

        try {
            const reg = await getLocalRegistrations();
            const key = loginEmail.trim().toLowerCase();
            const localRecord = reg[key];
            if (!localRecord || localRecord.password !== loginPassword) {
                setErrorText('Invalid email or password.');
                return;
            }
            login(localRecord.userData);
            goToFeed();
        } finally {
            setBusy(false);
        }
    };

    const goSignupNext = async () => {
        setErrorText('');
        setFieldErrors({});
        if (signupScreen === 'photo') {
            await handleProfilePictureSubmit();
            return;
        }
        if (signupScreen === 'type') {
            if (!accountType) {
                setErrorText('Select one.');
                return;
            }
            setStep(step + 1);
            return;
        }
        if (signupScreen === 'email') {
            if (!email.trim()) {
                setFieldErrors({ email: 'Email is required.' });
                setErrorText('Enter your email.');
                return;
            }
            setBusy(true);
            try {
                const availability = await checkSignupAvailability({ email: email.trim() });
                if (availability.email_taken) {
                    setFieldErrors({ email: 'This email is already taken. Try logging in instead.' });
                    setErrorText('This email is already registered.');
                    return;
                }
                if (availability.errors?.email?.[0]) {
                    setFieldErrors({ email: availability.errors.email[0] });
                    setErrorText('Please fix the highlighted fields.');
                    return;
                }
                setStep(step + 1);
            } catch (err: any) {
                const msg = String(err?.message || '');
                const isConnection = err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
                setErrorText(isConnection ? 'Cannot reach the server. Check Laravel is running and try again.' : msg || 'Could not verify email. Try again.');
            } finally {
                setBusy(false);
            }
            return;
        }
        if (signupScreen === 'password') {
            const issue = signupPasswordIssue(password);
            if (issue) {
                setFieldErrors({ password: issue });
                setErrorText(issue);
                return;
            }
            setConfirmPassword(password);
            setStep(step + 1);
            return;
        }
        if (signupScreen === 'name') {
            if (!name.trim()) {
                setFieldErrors({ name: isBusinessAccount ? 'Business name is required.' : 'Full name is required.' });
                setErrorText('Enter a name.');
                return;
            }
            if (isBusinessAccount && businessUsername.length < 3) {
                setFieldErrors({ name: 'Use a business name with at least 3 letters or numbers.' });
                setErrorText('Use a business name with at least 3 letters or numbers.');
                return;
            }
            if (!isBusinessAccount) {
                setStep(step + 1);
                return;
            }
            setBusy(true);
            try {
                const availability = await checkSignupAvailability({ username: businessUsername });
                if (availability.username_taken) {
                    setFieldErrors({ name: 'This name is already taken. Try another.' });
                    setErrorText('This name is already taken. Try another.');
                    return;
                }
                setStep(step + 1);
            } catch (err: any) {
                const msg = String(err?.message || '');
                setErrorText(msg || 'Could not verify that name. Try again.');
            } finally {
                setBusy(false);
            }
            return;
        }
        if (signupScreen === 'birthday') {
            if (!birthMonth || !birthDay || !birthYear) {
                setFieldErrors({ birthdate: 'Please enter your date of birth.' });
                setErrorText('Enter your date of birth.');
                return;
            }
            const age = getAgeFromBirthday();
            if (age === null) {
                setFieldErrors({ birthdate: 'Please enter a valid date of birth.' });
                setErrorText('Enter a valid date of birth.');
                return;
            }
            if (age < MIN_AGE) {
                setFieldErrors({ birthdate: `You must be at least ${MIN_AGE} years old.` });
                setErrorText(`You must be at least ${MIN_AGE} years old.`);
                return;
            }
            setStep(step + 1);
            return;
        }
        if (signupScreen === 'place') {
            if (!homeLocationComplete) {
                setFieldErrors({
                    homeLocation: showManualPlace
                        ? 'Enter your town, county or region, and country.'
                        : 'Search and pick a place from the list.',
                });
                setErrorText('Choose the place for your news feed.');
                return;
            }
            setStep(step + 1);
            return;
        }
        if (signupScreen === 'username') {
            const usernameError = validateSignupUsername(username);
            if (usernameError) {
                setFieldErrors({ username: usernameError });
                setErrorText(usernameError);
                return;
            }
            setBusy(true);
            try {
                const availability = await checkSignupAvailability({ username: sanitizeSignupUsernameInput(username) });
                if (availability.username_taken) {
                    setFieldErrors({ username: 'This username is already taken. Try another.' });
                    setErrorText('Please choose a different username.');
                    return;
                }
                setStep(step + 1);
            } catch (err: any) {
                const msg = String(err?.message || '');
                setErrorText(msg || 'Could not verify username. Try again.');
            } finally {
                setBusy(false);
            }
        }
    };

    const handleStep1Submit = async () => {
        setErrorText('');
        setFieldErrors({});
        const nextErrors: Record<string, string> = {};
        if (!email) nextErrors.email = 'Email is required.';
        if (!passwordNorm) nextErrors.password = 'Password is required.';
        if (!confirmPasswordNorm) nextErrors.confirmPassword = 'Please confirm password.';
        if (passwordNorm && passwordNorm.length < 8) nextErrors.password = 'Password must be at least 8 characters.';
        if (passwordNorm && confirmPasswordNorm && passwordNorm !== confirmPasswordNorm) {
            nextErrors.confirmPassword = 'Passwords do not match.';
        }
        if (!accountType) nextErrors.accountType = 'Select one.';
        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setErrorText('Please fix the highlighted fields.');
            return;
        }

        setBusy(true);
        try {
            const availability = await checkSignupAvailability({ email: email.trim() });
            if (availability.email_taken) {
                setFieldErrors({ email: 'This email is already taken. Try logging in instead.' });
                setErrorText('This email is already registered.');
                return;
            }
            if (availability.errors?.email?.[0]) {
                setFieldErrors({ email: availability.errors.email[0] });
                setErrorText('Please fix the highlighted fields.');
                return;
            }
            setStep(2);
        } catch (err: any) {
            const msg = String(err?.message || '');
            const isConnection =
                err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
            setErrorText(
                isConnection
                    ? 'Cannot reach the server. Check Laravel is running and try again.'
                    : msg || 'Could not verify email. Try again.',
            );
        } finally {
            setBusy(false);
        }
    };

    const handleStep2Submit = async () => {
        setErrorText('');
        setFieldErrors({});
        const nextErrors: Record<string, string> = {};
        if (!name.trim()) {
            nextErrors.name = isBusinessAccount ? 'Business name is required.' : 'Full name is required.';
        } else if (isBusinessAccount && businessUsername.length < 3) {
            nextErrors.name = 'Use a business name with at least 3 letters or numbers. That is the name people see.';
        }
        if (!isBusinessAccount) {
            const usernameError = validateSignupUsername(username);
            if (usernameError) nextErrors.username = usernameError;
        }
        if (!birthMonth || !birthDay || !birthYear) {
            nextErrors.birthdate = isBusinessAccount
                ? 'Please enter the account owner’s date of birth.'
                : 'Please enter your date of birth.';
        }
        const age = getAgeFromBirthday();
        if (age === null && birthMonth && birthDay && birthYear) {
            nextErrors.birthdate = 'Please enter a valid date of birth.';
        } else if (age !== null && age < MIN_AGE) {
            nextErrors.birthdate = isBusinessAccount
                ? `The account owner must be at least ${MIN_AGE} years old.`
                : `You must be at least ${MIN_AGE} years old.`;
        }
        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setErrorText('Please complete all required profile fields.');
            return;
        }

        setBusy(true);
        try {
            const cleanUsername = isBusinessAccount ? businessUsername : sanitizeSignupUsernameInput(username);
            const availability = await checkSignupAvailability({ username: cleanUsername });
            if (availability.username_taken) {
                const taken = 'This name is already taken. Try another.';
                setFieldErrors(isBusinessAccount ? { name: taken } : { username: 'This username is already taken. Try another.' });
                setErrorText(isBusinessAccount ? taken : 'Please choose a different username.');
                return;
            }
            if (availability.errors?.username?.[0]) {
                setFieldErrors({ username: availability.errors.username[0] });
                setErrorText('Please fix the highlighted fields.');
                return;
            }
            setStep(3);
        } catch (err: any) {
            const msg = String(err?.message || '');
            const isConnection =
                err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
            setErrorText(
                isConnection
                    ? 'Cannot reach the server. Check Laravel is running and try again.'
                    : msg || 'Could not verify username. Try again.',
            );
        } finally {
            setBusy(false);
        }
    };

    const handleStep3Submit = () => {
        setErrorText('');
        setFieldErrors({});
        if (homeLocationComplete) {
            setStep(4);
            return;
        }
        setFieldErrors({
            homeLocation:
                locationEntryMode === 'manual'
                    ? isBusinessAccount
                        ? 'Enter your business local area, region/city, and country.'
                        : 'Enter your local area, region/city, and country.'
                    : isBusinessAccount
                      ? 'Search your business town or area and pick a suggestion, or enter location manually.'
                      : 'Search your town or local area and pick a suggestion, or enter location manually.',
        });
        setErrorText('Please choose the location that will power your news feeds.');
    };

    const handleProfilePictureSubmit = async () => {
        setBusy(true);
        setErrorText('');
        const age = getAgeFromBirthday();
        const consentTimestamp = new Date().toISOString();
        const cleanUsername = isBusinessAccount ? businessUsernameFromName(name) : sanitizeSignupUsernameInput(username);
        const handle = buildGazetteerHandle(cleanUsername || 'user', regional);
        const userData = {
            name: name.trim(),
            email: email.trim(),
            password: password,
            age: age ?? undefined,
            interests: [],
            local: local,
            regional: regional,
            national: national,
            handle,
            countryFlag: normalizeCountryFlagInput('', national),
            avatarUrl: profilePicture || undefined,
            accountType: accountType || 'personal',
            businessAddress: accountType === 'business' ? businessAddress.trim() || undefined : undefined,
            latitude: accountType === 'business' ? businessLatitude ?? undefined : undefined,
            longitude: accountType === 'business' ? businessLongitude ?? undefined : undefined,
            termsAcceptedAt: consentTimestamp,
            guidelinesAcceptedAt: consentTimestamp,
        };

        try {
            const apiResponse = await registerUser({
                username: cleanUsername,
                email: email.trim(),
                password,
                displayName: name.trim(),
                handle,
                locationLocal: String(local || '').trim(),
                locationRegional: String(regional || '').trim(),
                locationNational: String(national || '').trim(),
                accountType: accountType as 'personal' | 'business' | 'general',
                isBusiness: accountType === 'business',
                businessAddress: accountType === 'business' ? businessAddress.trim() || undefined : undefined,
                latitude: accountType === 'business' ? businessLatitude : undefined,
                longitude: accountType === 'business' ? businessLongitude : undefined,
                inviteHandle: inviteHandle || undefined,
            });
            if (apiResponse?.token) {
                await persistAuthToken(apiResponse.token);
            }
            if (inviteHandle) {
                void AsyncStorage.removeItem(INVITE_HANDLE_KEY);
            }
            const mapped = mapLaravelUserToAppFields(apiResponse?.user || {});
            const photoUri = profilePicture;
            let hostedAvatar = mapped.avatarUrl as string | undefined;
            if (photoUri) {
                const { persistLocalAvatarToLaravel } = await import('../utils/syncHostedAvatar');
                hostedAvatar =
                    (await Promise.race([
                        persistLocalAvatarToLaravel(handle, photoUri),
                        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 12000)),
                    ])) || hostedAvatar;
            }
            const mergedUser = {
                ...userData,
                password: '',
                id: mapped.id ?? userData.handle,
                handle: String(mapped.handle || userData.handle),
                name: String(mapped.name || userData.name),
                // Prefer server-persisted passport tiers (drives Local / Regional / National feeds).
                local: String(mapped.local || userData.local || '').trim(),
                regional: String(mapped.regional || userData.regional || '').trim(),
                national: String(mapped.national || userData.national || '').trim(),
                avatarUrl: hostedAvatar || userData.avatarUrl,
                accountType: (mapped.accountType as 'personal' | 'business' | 'general') || userData.accountType,
                is_private: mapped.is_private,
            };
            await saveLocalRegistration(email.trim(), password, mergedUser);
            await enterLiveSession(mergedUser);
            if (photoUri && !hostedAvatar) {
                void import('../utils/syncHostedAvatar').then(({ persistLocalAvatarToLaravel }) =>
                    persistLocalAvatarToLaravel(handle, photoUri).then((url) => {
                        if (url) login({ ...mergedUser, avatarUrl: url });
                    }),
                );
            }
            return;
        } catch (err: any) {
            const { isMockMode } = await import('../api/apiMode');
            if (!isMockMode()) {
                const msg = String(err?.message || 'Registration failed');
                const isConnection =
                    err?.name === 'ConnectionRefused' || msg.includes('CONNECTION_REFUSED');
                const responseErrors = (err as any)?.response?.errors || {};
                const emailErr = Array.isArray(responseErrors.email)
                    ? String(responseErrors.email[0] || '')
                    : '';
                const usernameErr = Array.isArray(responseErrors.username)
                    ? String(responseErrors.username[0] || '')
                    : '';
                const handleErr = Array.isArray(responseErrors.handle)
                    ? String(responseErrors.handle[0] || '')
                    : '';
                if (/email/i.test(emailErr) || /email.*(taken|unique|already)/i.test(msg)) {
                    setStep(1);
                    setFieldErrors({
                        email: emailErr || 'This email is already taken. Try logging in instead.',
                    });
                    setErrorText('This email is already registered.');
                } else if (
                    /username/i.test(usernameErr) ||
                    /username.*(taken|unique|already)/i.test(msg) ||
                    /handle.*(taken|unique|already)/i.test(handleErr) ||
                    /handle.*(taken|unique|already)/i.test(msg)
                ) {
                    setStep(2);
                    setFieldErrors({
                        username:
                            usernameErr ||
                            handleErr ||
                            'This username is already taken. Try another.',
                    });
                    setErrorText('Please choose a different username.');
                } else {
                    setErrorText(
                        isConnection
                            ? 'Cannot reach the server. Check Laravel is running and try again.'
                            : msg,
                    );
                }
                setBusy(false);
                return;
            }
            // Mock mode: keep local registration fallback
        }

        await saveLocalRegistration(email.trim(), password, userData);
        login(userData);
        setBusy(false);
        goToFeed();
    };

    const applyProfileAsset = (response: ImagePicker.ImagePickerResponse, sourceLabel: string) => {
        if (response.didCancel) return;
        if (response.errorCode) {
            gazetteerAlert(
                `${sourceLabel} error`,
                response.errorMessage || `Could not open ${sourceLabel.toLowerCase()}.`,
            );
            return;
        }
        const uri = response.assets?.[0]?.uri;
        if (!uri) {
            gazetteerAlert('No photo', 'Please choose or take a photo and try again.');
            return;
        }
        setProfilePicture(uri);
    };

    const pickProfileFromLibrary = async () => {
        const allowed = await ensureGalleryMediaPermission();
        if (!allowed) {
            gazetteerAlert(
                'Photo library access needed',
                'Allow photo access in Settings so you can choose a profile picture.',
            );
            return;
        }
        ImagePicker.launchImageLibrary(
            {
                mediaType: 'photo',
                quality: 0.9,
                selectionLimit: 1,
                includeBase64: false,
            },
            trackPickerCallback((response) => applyProfileAsset(response, 'Photo library')),
        );
    };

    const pickProfileFromCamera = async () => {
        const allowed = await ensureCameraPermission();
        if (!allowed) {
            gazetteerAlert(
                'Camera access needed',
                'Allow camera access in Settings so you can take a profile picture.',
            );
            return;
        }
        launchNativeCamera(
            {
                mediaType: 'photo',
                quality: 0.9,
                saveToPhotos: true,
                cameraType: 'front',
            },
            (response) => applyProfileAsset(response, 'Camera'),
        );
    };

    const handleProfilePictureSelect = () => {
        setPhotoSourceMenuOpen(true);
    };

    return (
        <View style={styles.shell}>
            <LinearGradient
                colors={[...UEFA_PASSPORT_GRADIENT]}
                locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
            />
        <GazetteerScreenShell edges={['top', 'bottom']} ambient={false} style={styles.shellTransparent}>
            <KeyboardAvoidingView
                style={styles.screen}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
            <View style={styles.screen}>
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={styles.scrollContent}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                >
                <View style={[styles.form, mode === 'login' && styles.loginFormShell]}>
                    <View style={mode === 'login' ? styles.loginFormInner : undefined}>
                    {/* Header */}
                    <View style={styles.header}>
                        <Text style={styles.tagline}>No algorithms just places</Text>
                        <Text style={styles.title}>Gazetteer</Text>
                        <Text style={styles.subtitle}>
                            {mode === 'login' ? 'Log in to your account' : signupStepTitle}
                        </Text>

                        {mode === 'signup' ? (
                            <View style={styles.progressTrack}>
                                <View style={[styles.progressFill, { width: `${(step / signupScreens.length) * 100}%` }]} />
                            </View>
                        ) : null}
                    </View>

                    {!!errorText && <Text style={styles.errorText}>{errorText}</Text>}

                    {mode === 'login' && (
                        <View style={styles.stepContent}>
                            <TextInput
                                value={loginEmail}
                                onChangeText={setLoginEmail}
                                placeholder="Email or handle"
                                placeholderTextColor="#9CA3AF"
                                style={styles.input}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoCorrect={false}
                                autoComplete="off"
                                textContentType="username"
                            />
                            {!!getFieldError('loginEmail') && <Text style={styles.fieldErrorText}>{getFieldError('loginEmail')}</Text>}
                            <View style={styles.passwordField}>
                                <TextInput
                                    value={loginPassword}
                                    onChangeText={setLoginPassword}
                                    placeholder="Gazetteer password"
                                    placeholderTextColor="#9CA3AF"
                                    style={[styles.input, styles.passwordInput]}
                                    secureTextEntry={!showLoginPassword}
                                    autoComplete="off"
                                    textContentType="password"
                                    autoCorrect={false}
                                />
                                <TouchableOpacity style={styles.eyeOverlay} onPress={() => setShowLoginPassword((v) => !v)}>
                                    <Icon name={showLoginPassword ? 'eye-off' : 'eye'} size={ox(18)} color="#9CA3AF" />
                                </TouchableOpacity>
                            </View>
                            {!!getFieldError('loginPassword') && <Text style={styles.fieldErrorText}>{getFieldError('loginPassword')}</Text>}
                            <TouchableOpacity
                                onPress={() => {
                                    setForgotEmail(loginEmail.trim());
                                    setForgotStep(1);
                                    setForgotCode('');
                                    setForgotDebugCode('');
                                    setForgotPassword('');
                                    setForgotConfirm('');
                                    setForgotError('');
                                    setForgotOpen(true);
                                }}
                            >
                                <Text style={styles.forgotText}>Forgot password?</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={handleLoginSubmit}
                                style={[styles.submitButton, styles.loginSubmitButton]}
                                disabled={busy}
                            >
                                <Text style={[styles.submitButtonText, styles.loginSubmitButtonText]}>
                                    {busy ? 'Logging in…' : 'Log in'}
                                </Text>
                            </TouchableOpacity>
                            <Text style={styles.switchModeText}>
                                Don&apos;t have an account?{' '}
                                <Text style={styles.linkText} onPress={() => switchMode('signup')}>
                                    Sign up
                                </Text>
                            </Text>
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'type' && (
                        <View style={styles.stepContent}>
                            <Text style={styles.accountTypePrompt}>Select one</Text>
                            <View style={styles.accountTypeList}>
                                {SIGNUP_ACCOUNT_OPTIONS.map((option) => (
                                    <SignupAccountPill
                                        key={option.type}
                                        type={option.type}
                                        title={option.title}
                                        subtitle={option.subtitle}
                                        accent={option.accent}
                                        selected={accountType === option.type}
                                        dimmed={Boolean(accountType) && accountType !== option.type}
                                        onPress={() => setAccountType(option.type)}
                                    />
                                ))}
                            </View>
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'email' && (
                        <View style={styles.stepContent}>
                            <TextInput
                                value={email}
                                onChangeText={setEmail}
                                placeholder="Email"
                                placeholderTextColor="#6B7280"
                                style={styles.input}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoFocus
                            />
                            {!!getFieldError('email') && <Text style={styles.fieldErrorText}>{getFieldError('email')}</Text>}
                            <Text style={styles.hintText}>
                                By continuing, you agree to the{' '}
                                <Text style={styles.linkText} onPress={() => navigation.navigate('Terms')}>Terms</Text>
                                {' '}and{' '}
                                <Text style={styles.linkText} onPress={() => navigation.navigate('Terms')}>Community Guidelines</Text>
                                . You must be 13 or older.
                            </Text>
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'password' && (
                        <View style={styles.stepContent}>
                            <View style={styles.passwordRow}>
                                <TextInput
                                    value={password}
                                    onChangeText={(value) => {
                                        setPassword(value);
                                        if (signupPasswordIssue(value) == null) {
                                            setFieldErrors({});
                                            setErrorText('');
                                        }
                                    }}
                                    placeholder="Password, 8+ characters"
                                    placeholderTextColor="#6B7280"
                                    style={[styles.input, { flex: 1 }]}
                                    secureTextEntry={!showSignupPassword}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                    autoFocus
                                />
                                <TouchableOpacity style={styles.eyeButton} onPress={() => setShowSignupPassword((v) => !v)}>
                                    <Icon name={showSignupPassword ? 'eye-off' : 'eye'} size={ox(18)} color="#9CA3AF" />
                                </TouchableOpacity>
                            </View>
                            {!!getFieldError('password') && <Text style={styles.fieldErrorText}>{getFieldError('password')}</Text>}
                            <Text style={[styles.hintText, { marginTop: ox(8) }, signupPasswordIssue(password) == null && styles.passwordHintMet]}>
                                Use 8 or more characters, with a letter and a number.
                            </Text>
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'name' && (
                        <View style={styles.stepContent}>
                            <TextInput
                                value={name}
                                onChangeText={setName}
                                placeholder={isBusinessAccount ? 'Business name' : 'Full name'}
                                placeholderTextColor="#6B7280"
                                style={styles.input}
                                autoComplete="name"
                                autoCapitalize="words"
                                autoFocus
                            />
                            {!!getFieldError('name') && <Text style={styles.fieldErrorText}>{getFieldError('name')}</Text>}
                            {isBusinessAccount && businessUsername.length >= 3 ? (
                                <Text style={styles.hintText}>Your handle will be {handlePreview}</Text>
                            ) : null}
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'birthday' && (
                        <View style={styles.stepContent}>
                            <Text style={styles.hintText}>
                                {isBusinessAccount ? 'Account owner’s date of birth. You must be 13 or older.' : 'You must be 13 or older.'}
                            </Text>
                            <View style={styles.birthdateRow}>
                                <TouchableOpacity
                                    style={[styles.input, styles.birthMonthBtn]}
                                    onPress={() => setMonthMenuOpen(true)}
                                    activeOpacity={0.85}
                                >
                                    <Text style={birthMonth ? styles.birthMonthValue : styles.birthMonthPlaceholder} numberOfLines={1}>
                                        {birthMonth ? MONTHS[Math.max(0, parseInt(birthMonth, 10) - 1)] || 'Month' : 'Month'}
                                    </Text>
                                    <Icon name="chevron-down" size={ox(16)} color="#9CA3AF" />
                                </TouchableOpacity>
                                <TextInput
                                    value={birthDay}
                                    onChangeText={(v) => setBirthDay(v.replace(/\D/g, '').slice(0, 2))}
                                    placeholder="Day"
                                    placeholderTextColor="#6B7280"
                                    style={[styles.input, styles.birthInput]}
                                    keyboardType="numeric"
                                    maxLength={2}
                                />
                                <TextInput
                                    value={birthYear}
                                    onChangeText={(v) => setBirthYear(v.replace(/\D/g, '').slice(0, 4))}
                                    placeholder="Year"
                                    placeholderTextColor="#6B7280"
                                    style={[styles.input, styles.birthInputLarge]}
                                    keyboardType="numeric"
                                    maxLength={4}
                                />
                            </View>
                            {!!getFieldError('birthdate') && <Text style={styles.fieldErrorText}>{getFieldError('birthdate')}</Text>}
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'place' && (
                        <View style={styles.stepContent}>
                            <Text style={styles.hintText}>This sets your news feed.</Text>
                            {showManualPlace ? (
                                <>
                                    <TextInput value={local} onChangeText={setLocal} placeholder="Town or neighbourhood" placeholderTextColor="#6B7280" style={styles.input} autoCapitalize="words" />
                                    <TextInput value={regional} onChangeText={setRegional} placeholder="County or region" placeholderTextColor="#6B7280" style={styles.input} autoCapitalize="words" />
                                    <TextInput value={national} onChangeText={setNational} placeholder="Country" placeholderTextColor="#6B7280" style={styles.input} autoCapitalize="words" />
                                </>
                            ) : (
                                <PlaceAutocompleteField
                                    value={homeLocationQuery}
                                    onChange={(v) => {
                                        setHomeLocationQuery(v);
                                        if (local || regional || national) {
                                            setLocal('');
                                            setRegional('');
                                            setNational('');
                                        }
                                    }}
                                    onSelectSuggestion={(suggestion) => {
                                        applyHomeLocation(suggestion);
                                        setShowManualPlace(false);
                                        if (isBusinessAccount) void applyBusinessAddress(suggestion);
                                    }}
                                    placeholder="Town or area"
                                />
                            )}
                            {!!getFieldError('homeLocation') && <Text style={styles.fieldErrorText}>{getFieldError('homeLocation')}</Text>}
                            {!homeLocationComplete && !showManualPlace && homeLocationQuery.trim().length >= 2 ? (
                                <Text style={styles.warnText}>Select a suggestion from the list.</Text>
                            ) : null}
                            {homeLocationComplete ? (
                                <View style={styles.locationOk}>
                                    <Icon name="checkmark-circle" size={ox(18)} color="#7A8AF0" />
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.locationOkTitle}>
                                            Your feed follows {signupFeedTierRows(local, regional, national).map((row) => row.value).join(', ') || [local, regional, national].filter(Boolean).join(', ')}.
                                        </Text>
                                        <TouchableOpacity onPress={clearHomeLocation}>
                                            <Text style={styles.linkText}>Change</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : null}
                            <TouchableOpacity onPress={() => setShowManualPlace((open) => !open)}>
                                <Text style={styles.linkText}>{showManualPlace ? 'Search instead' : 'Can’t find it?'}</Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'username' && (
                        <View style={styles.stepContent}>
                            <TextInput
                                value={username}
                                onChangeText={(v) => setUsername(sanitizeSignupUsernameInput(v))}
                                placeholder="One word, e.g. John or JohnS"
                                placeholderTextColor="#6B7280"
                                style={styles.input}
                                autoCapitalize="none"
                                autoCorrect={false}
                                autoFocus
                            />
                            {!!getFieldError('username') && <Text style={styles.fieldErrorText}>{getFieldError('username')}</Text>}
                            {sanitizeSignupUsernameInput(username).length >= 3 && regional ? (
                                <Text style={styles.hintText}>Your handle will be {handlePreview}</Text>
                            ) : null}
                        </View>
                    )}

                    {mode === 'signup' && signupScreen === 'photo' && (
                        <View style={[styles.stepContent, styles.step3Content]}>
                            <Text style={styles.step3Handle}>{handlePreview}</Text>
                            <Text style={styles.step3Location} numberOfLines={2}>
                                {[local, regional, national].filter(Boolean).join(' · ')}
                            </Text>
                            <View style={styles.avatarContainer}>
                                <Avatar src={profilePicture || undefined} name={name || 'User'} size="xl" />
                            </View>
                            <View style={styles.photoActions}>
                                <TouchableOpacity onPress={handleProfilePictureSelect} style={styles.photoButton}>
                                    <Icon name="images-outline" size={ox(20)} color="#FFFFFF" />
                                    <Text style={styles.photoButtonText}>{profilePicture ? 'Change photo' : 'Add photo'}</Text>
                                </TouchableOpacity>
                                {profilePicture ? (
                                    <TouchableOpacity onPress={() => setProfilePicture(null)} style={styles.removePhotoBtn}>
                                        <Text style={styles.removePhotoText}>Remove</Text>
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                            <Text style={styles.photoHint}>Optional. Initials are used if you skip.</Text>
                        </View>
                    )}
                    </View>
                </View>
            </ScrollView>

            {mode === 'signup' ? (
                <View ref={signupDockRef} style={[styles.signupDock, keyboardPad > 0 ? { marginBottom: keyboardPad } : null]}>
                    {signupScreen === 'type' && accountType ? (
                        <Animated.View
                            style={[
                                styles.accountTypeConfirm,
                                { opacity: confirmOpacity, transform: [{ translateY: confirmShift }] },
                            ]}
                        >
                            <SignupAccountTick type={accountType} size={ox(18)} />
                            <Text style={styles.accountTypeConfirmText}>
                                {accountType === 'business'
                                    ? 'Business'
                                    : accountType === 'general'
                                      ? 'General'
                                      : 'Creator'}{' '}
                                selected
                            </Text>
                        </Animated.View>
                    ) : null}
                    <View style={styles.footerActionsRow}>
                        {step > 1 ? (
                            <TouchableOpacity
                                onPress={() => setStep(step - 1)}
                                disabled={busy}
                                style={styles.footerBackButton}
                            >
                                <Text style={styles.footerBackButtonText}>Back</Text>
                            </TouchableOpacity>
                        ) : null}
                        <Animated.View
                            style={[
                                styles.footerNextSlot,
                                signupScreen === 'type' ? { transform: [{ scale: nextScale }] } : null,
                            ]}
                        >
                            <TouchableOpacity
                                onPress={() => void goSignupNext()}
                                style={[
                                    styles.footerPrimaryButton,
                                    styles.footerNextFill,
                                    signupScreen === 'type' && styles.footerNextPill,
                                    busy && styles.submitButtonDisabled,
                                ]}
                                disabled={busy}
                            >
                                <Text
                                    style={[
                                        styles.submitButtonText,
                                        signupScreen === 'type' && styles.footerNextText,
                                    ]}
                                >
                                    {busy ? 'Please wait...' : signupScreen === 'photo' ? 'Create account' : 'Next'}
                                </Text>
                            </TouchableOpacity>
                        </Animated.View>
                    </View>
                </View>
            ) : null}

            </View>
            </KeyboardAvoidingView>
            <Modal visible={forgotOpen} transparent animationType="fade" onRequestClose={() => setForgotOpen(false)}>
                <View style={styles.modalOverlay}>
                    <View style={styles.forgotModalCard}>
                        <Text style={styles.forgotTitle}>
                            {forgotStep === 1 ? 'Forgot password' : 'Enter code'}
                        </Text>
                        <Text style={styles.forgotHint}>
                            {forgotStep === 1
                                ? 'We’ll send a 6-digit code. Without Mailgun it shows on this screen.'
                                : forgotDebugCode
                                  ? `No email yet — your code is ${forgotDebugCode}`
                                  : 'Enter the 6-digit code, then choose a new password.'}
                        </Text>
                        {forgotStep === 1 ? (
                            <TextInput
                                value={forgotEmail}
                                onChangeText={setForgotEmail}
                                placeholder="Email or handle"
                                placeholderTextColor="#9CA3AF"
                                style={styles.input}
                                keyboardType="email-address"
                                autoCapitalize="none"
                                autoCorrect={false}
                            />
                        ) : (
                            <>
                                <TextInput
                                    value={forgotCode}
                                    onChangeText={setForgotCode}
                                    placeholder="6-digit code"
                                    placeholderTextColor="#9CA3AF"
                                    style={styles.input}
                                    keyboardType="number-pad"
                                    maxLength={6}
                                    autoCorrect={false}
                                />
                                <TextInput
                                    value={forgotPassword}
                                    onChangeText={setForgotPassword}
                                    placeholder="New password (8+ characters)"
                                    placeholderTextColor="#9CA3AF"
                                    style={styles.input}
                                    secureTextEntry
                                    autoCapitalize="none"
                                />
                                <TextInput
                                    value={forgotConfirm}
                                    onChangeText={setForgotConfirm}
                                    placeholder="Confirm new password"
                                    placeholderTextColor="#9CA3AF"
                                    style={styles.input}
                                    secureTextEntry
                                    autoCapitalize="none"
                                />
                            </>
                        )}
                        {!!forgotError && <Text style={styles.errorText}>{forgotError}</Text>}
                        <View style={styles.forgotActions}>
                            <TouchableOpacity
                                style={styles.backButton}
                                onPress={() => {
                                    if (forgotStep === 2) {
                                        setForgotStep(1);
                                        setForgotError('');
                                        return;
                                    }
                                    setForgotOpen(false);
                                }}
                            >
                                <Text style={styles.backButtonText}>{forgotStep === 2 ? 'Back' : 'Cancel'}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.submitButton}
                                onPress={() => {
                                    void (forgotStep === 1 ? handleForgotSendCode() : handleForgotSubmit());
                                }}
                                disabled={forgotBusy}
                            >
                                <Text style={styles.submitButtonText}>
                                    {forgotBusy
                                        ? 'Please wait…'
                                        : forgotStep === 1
                                          ? 'Send code'
                                          : 'Save and log in'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
            <GazetteerMenuSheet
                visible={photoSourceMenuOpen}
                title="Profile photo"
                subtitle="Choose a source"
                onDismiss={() => setPhotoSourceMenuOpen(false)}
                options={[
                    {
                        label: 'Photo library',
                        icon: 'images-outline',
                        onPress: () => {
                            setPhotoSourceMenuOpen(false);
                            void pickProfileFromLibrary();
                        },
                    },
                    {
                        label: 'Camera',
                        icon: 'camera-outline',
                        onPress: () => {
                            setPhotoSourceMenuOpen(false);
                            void pickProfileFromCamera();
                        },
                    },
                ]}
            />
            <GazetteerMenuSheet
                visible={monthMenuOpen}
                title="Birth month"
                subtitle="Select your birth month"
                onDismiss={() => setMonthMenuOpen(false)}
                options={MONTHS.map((month, index) => ({
                    label: month,
                    onPress: () => setBirthMonth(String(index + 1)),
                }))}
            />
        </GazetteerScreenShell>
        </View>
    );
}

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
    },
    shell: {
        flex: 1,
        backgroundColor: SCREEN_CANVAS_BASE,
    },
    shellTransparent: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    screen: {
        flex: 1,
    },
    scroll: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        padding: ox(16),
        paddingBottom: ox(8),
    },
    form: {
        ...glassPanel,
        backgroundColor: 'transparent',
        borderRadius: ox(20),
        maxWidth: 400,
        width: '100%',
        alignSelf: 'center',
    },
    loginFormShell: {
        borderRadius: ox(16),
        padding: 0,
        backgroundColor: 'transparent',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
    },
    loginFormInner: {
        borderRadius: ox(14),
        backgroundColor: 'transparent',
        overflow: 'hidden',
    },
    tagline: {
        fontSize: ox(12),
        color: '#6B7280',
        marginBottom: ox(8),
        textAlign: 'center',
    },
    progressTrack: {
        marginTop: ox(16),
        height: 2,
        width: 200,
        maxWidth: '80%',
        borderRadius: ox(999),
        backgroundColor: 'rgba(255,255,255,0.1)',
        overflow: 'hidden',
        alignSelf: 'center',
    },
    progressFill: {
        height: '100%',
        backgroundColor: '#7A8AF0',
        borderRadius: ox(999),
    },
    header: {
        padding: ox(40),
        paddingBottom: ox(24),
        alignItems: 'center',
    },
    title: {
        fontSize: ox(28),
        fontWeight: '300',
        color: '#FFFFFF',
        marginBottom: ox(8),
    },
    subtitle: {
        fontSize: ox(14),
        color: '#9CA3AF',
        marginBottom: ox(24),
        textAlign: 'center',
    },
    modeRow: {
        flexDirection: 'row',
        gap: ox(8),
        marginBottom: ox(16),
    },
    modePill: {
        borderWidth: 1,
        borderColor: '#374151',
        borderRadius: ox(999),
        paddingHorizontal: ox(14),
        paddingVertical: ox(6),
        backgroundColor: '#111827',
    },
    modePillActive: {
        backgroundColor: '#FFFFFF',
        borderColor: '#FFFFFF',
    },
    modePillText: {
        color: '#D1D5DB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    modePillTextActive: {
        color: '#111827',
    },
    errorText: {
        color: '#FCA5A5',
        textAlign: 'center',
        fontSize: ox(12),
        marginBottom: ox(8),
        paddingHorizontal: ox(20),
    },
    fieldErrorText: {
        color: '#FCA5A5',
        fontSize: ox(11),
        marginTop: ox(-6),
        marginBottom: ox(2),
    },
    passwordMatchOk: {
        color: '#4ADE80',
        fontSize: ox(12),
        fontWeight: '600',
        marginTop: ox(-4),
    },
    passwordMatchWarn: {
        color: '#FBBF24',
        fontSize: ox(12),
        fontWeight: '600',
        marginTop: ox(-4),
    },
    passwordMatchBad: {
        color: '#FCA5A5',
        fontSize: ox(12),
        fontWeight: '600',
        marginTop: ox(-4),
    },
    passwordRow: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    passwordField: {
        position: 'relative',
        width: '100%',
    },
    passwordInput: {
        paddingRight: ox(44),
    },
    eyeOverlay: {
        position: 'absolute',
        right: 8,
        top: 0,
        bottom: 0,
        width: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
    },
    eyeButton: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(10),
        backgroundColor: '#111827',
        borderWidth: 1,
        borderColor: '#374151',
        alignItems: 'center',
        justifyContent: 'center',
    },
    forgotText: {
        color: '#7A8AF0',
        fontSize: ox(12),
        textAlign: 'right',
        marginBottom: ox(8),
    },
    switchModeText: {
        color: '#9CA3AF',
        fontSize: ox(12),
        textAlign: 'center',
        marginTop: ox(4),
    },
    stepContent: {
        paddingHorizontal: ox(20),
        paddingBottom: ox(16),
        gap: ox(12),
    },
    step3Content: {
        alignItems: 'center',
    },
    step3Handle: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
    },
    step3Location: {
        color: '#6B7280',
        fontSize: ox(12),
        textAlign: 'center',
        marginBottom: ox(8),
    },
    fieldLabel: {
        fontSize: ox(12),
        color: '#9CA3AF',
        marginBottom: ox(4),
    },
    hintText: {
        fontSize: ox(12),
        color: '#6B7280',
    },
    passwordHintMet: {
        color: '#FFFFFF',
    },
    warnText: {
        fontSize: ox(12),
        color: '#FCD34D',
    },
    linkText: {
        color: '#7A8AF0',
        fontSize: ox(12),
    },
    locationOk: {
        flexDirection: 'row',
        gap: ox(8),
        marginTop: ox(4),
    },
    locationOkTitle: {
        color: '#FFFFFF',
        fontSize: ox(14),
    },
    locationOkSub: {
        color: '#9CA3AF',
        fontSize: ox(12),
        marginTop: ox(2),
    },
    locationModeLink: {
        alignSelf: 'flex-start',
        paddingVertical: ox(4),
    },
    locationModeTabs: {
        flexDirection: 'row',
        gap: ox(8),
        width: '100%',
    },
    locationModeTab: {
        flex: 1,
        paddingVertical: ox(10),
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        backgroundColor: 'rgba(255,255,255,0.04)',
        alignItems: 'center',
    },
    locationModeTabActive: {
        borderColor: '#7A8AF0',
        backgroundColor: 'rgba(122,138,240,0.18)',
    },
    locationModeTabText: {
        fontSize: ox(13),
        fontWeight: '600',
        color: '#9CA3AF',
    },
    locationModeTabTextActive: {
        color: '#FFFFFF',
    },
    input: {
        width: '100%',
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        backgroundColor: 'rgba(255,255,255,0.05)',
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
        fontSize: ox(14),
        color: '#F9FAFB',
    },
    pickerContainer: {
        width: '100%',
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        backgroundColor: 'rgba(255,255,255,0.05)',
        overflow: 'hidden',
    },
    picker: {
        width: '100%',
        color: '#F9FAFB',
    },
    interestsContainer: {
        marginTop: ox(8),
    },
    birthdateRow: {
        flexDirection: 'row',
        gap: ox(8),
        alignItems: 'center',
    },
    birthMonthBtn: {
        flex: 1.35,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: ox(6),
    },
    birthMonthValue: {
        flexShrink: 1,
        color: '#F9FAFB',
        fontSize: ox(14),
        fontWeight: '500',
    },
    birthMonthPlaceholder: {
        flexShrink: 1,
        color: '#6B7280',
        fontSize: ox(14),
    },
    birthInput: {
        flex: 1,
    },
    birthInputLarge: {
        flex: 1.25,
    },
    accountTypeRow: {
        flexDirection: 'row',
        gap: ox(8),
        marginTop: ox(2),
    },
    accountTypePill: {
        flex: 1,
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: '#111827',
        paddingVertical: ox(10),
        alignItems: 'center',
    },
    accountTypePillActive: {
        backgroundColor: 'rgba(122,138,240,0.2)',
    },
    accountTypeText: {
        color: '#D1D5DB',
        fontSize: ox(13),
        fontWeight: '600',
    },
    accountTypeTextActive: {
        color: '#FFFFFF',
    },
    accountTypeBadgeRow: {
        alignItems: 'flex-start',
    },
    accountTypeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        paddingVertical: ox(6),
        paddingHorizontal: ox(10),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(61,155,143,0.45)',
        backgroundColor: 'rgba(61,155,143,0.12)',
    },
    accountTypeBadgeBusiness: {
        borderColor: 'rgba(251,191,36,0.45)',
        backgroundColor: 'rgba(251,191,36,0.12)',
    },
    accountTypeBadgeText: {
        fontSize: ox(12),
        fontWeight: '700',
        color: PASSPORT_PALETTE.wavePrimary,
    },
    accountTypeBadgeTextBusiness: {
        color: '#FBBF24',
    },
    accountTypePrompt: {
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
        textAlign: 'center',
        marginBottom: ox(4),
    },
    accountTypeList: {
        gap: 12,
    },
    accountTypePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 18,
        paddingVertical: 14,
        paddingHorizontal: 14,
        backgroundColor: 'rgba(255,255,255,0.04)',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    accountTypeCopy: {
        flex: 1,
        minWidth: 0,
    },
    accountTypeTitle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    accountTypeSubtitle: {
        color: '#9CA3AF',
        fontSize: 12,
        marginTop: 2,
    },
    accountTypeRadio: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.28)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    accountTypeConfirm: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
    },
    accountTypeConfirmText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    footerNextSlot: {
        flex: 1,
    },
    footerNextFill: {
        width: '100%',
        flexGrow: 0,
        flexShrink: 0,
        minHeight: ox(48),
    },
    footerNextPill: {
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
    },
    footerNextText: {
        color: '#0B0B0E',
        fontWeight: '700',
    },
    checkRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginTop: ox(8),
    },
    checkLabel: {
        color: '#D1D5DB',
        fontSize: ox(12),
    },
    interestsLabel: {
        fontSize: ox(12),
        color: '#9CA3AF',
        marginBottom: ox(12),
    },
    interestsChips: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(8),
        marginTop: ox(12),
    },
    interestChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        backgroundColor: '#3B82F6',
        borderRadius: ox(4),
    },
    interestChipText: {
        color: '#FFFFFF',
        fontSize: ox(12),
    },
    avatarContainer: {
        alignItems: 'center',
        marginBottom: ox(24),
    },
    photoButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        width: '100%',
        paddingVertical: ox(10),
        backgroundColor: '#3B82F6',
        borderRadius: ox(4),
    },
    photoButtonText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
    },
    removeButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        width: '100%',
        paddingVertical: ox(10),
        backgroundColor: '#E5E7EB',
        borderRadius: ox(4),
        marginTop: ox(12),
    },
    removeButtonText: {
        color: '#111827',
        fontSize: ox(14),
        fontWeight: '600',
    },
    photoHint: {
        fontSize: ox(12),
        color: '#6B7280',
        textAlign: 'center',
        marginTop: ox(8),
    },
    footer: {
        paddingHorizontal: ox(20),
        paddingTop: ox(12),
        paddingBottom: ox(16),
        borderTopWidth: 1,
        borderTopColor: 'rgba(255,255,255,0.1)',
        gap: ox(10),
        maxWidth: 400,
        width: '100%',
        alignSelf: 'center',
        backgroundColor: 'transparent',
    },
    swalFooter: {
        width: '100%',
        maxWidth: 400,
        alignSelf: 'center',
        borderTopLeftRadius: ox(16),
        borderTopRightRadius: ox(16),
        paddingHorizontal: ox(12),
        paddingTop: ox(4),
        paddingBottom: ox(6),
        gap: ox(4),
        backgroundColor: 'transparent',
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.14)',
    },
    swalHandleWrap: {
        alignItems: 'center',
        paddingBottom: 0,
    },
    swalHandle: {
        width: ox(36),
        height: ox(3),
        borderRadius: ox(2),
        backgroundColor: 'rgba(255,255,255,0.35)',
    },
    swalEyebrow: {
        fontSize: ox(11),
        fontWeight: '600',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        color: PASSPORT_PALETTE.wavePrimary,
        textAlign: 'center',
    },
    swalTitle: {
        fontSize: ox(15),
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'center',
        marginTop: -ox(2),
    },
    swalMessage: {
        fontSize: ox(13),
        color: 'rgba(232,238,242,0.85)',
        textAlign: 'center',
        lineHeight: ox(18),
    },
    legalDisclaimer: {
        color: 'rgba(243,244,246,0.72)',
        fontSize: ox(13),
        lineHeight: ox(18),
        textAlign: 'center',
    },
    legalDisclaimerLink: {
        color: '#7A8AF0',
        fontSize: ox(13),
        lineHeight: ox(18),
        textDecorationLine: 'underline',
    },
    swalConfirmBtn: {
        marginTop: 0,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        paddingVertical: ox(9),
        alignItems: 'center',
    },
    swalConfirmBtnText: {
        fontSize: ox(14),
        fontWeight: '700',
        color: '#111827',
    },
    swalActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        width: '100%',
        marginTop: ox(2),
    },
    swalPrimaryFlex: {
        flex: 1.35,
    },
    swalMeta: {
        fontSize: ox(11),
        color: 'rgba(232,238,242,0.7)',
        textAlign: 'center',
        marginTop: ox(2),
    },
    consentBox: {
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        backgroundColor: 'rgba(255,255,255,0.05)',
        padding: ox(12),
        gap: ox(10),
    },
    consentCompact: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: ox(6),
        width: '100%',
    },
    swalCheckRowCompact: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingVertical: ox(8),
        paddingHorizontal: ox(10),
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
        backgroundColor: SCREEN_CANVAS_BASE,
    },
    swalCheckLabelCompact: {
        flexShrink: 1,
        fontSize: ox(13),
        fontWeight: '600',
        color: '#F3F4F6',
    },
    checkRowCompact: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingVertical: ox(6),
        paddingHorizontal: ox(8),
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.04)',
    },
    checkLabelCompact: {
        flexShrink: 1,
        fontSize: ox(13),
        fontWeight: '600',
        color: '#E5E7EB',
    },
    consentCompactHint: {
        fontSize: ox(11),
        color: '#FBBF24',
        textAlign: 'center',
        marginTop: -ox(4),
    },
    consentTitle: {
        fontSize: ox(12),
        fontWeight: '600',
        color: '#D1D5DB',
    },
    photoActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: ox(8),
    },
    removePhotoBtn: {
        paddingVertical: ox(10),
        paddingHorizontal: ox(16),
    },
    removePhotoText: {
        color: '#9CA3AF',
        fontSize: ox(14),
    },
    signupDock: {
        paddingHorizontal: ox(16),
        paddingTop: ox(8),
        paddingBottom: ox(12),
        gap: ox(8),
        backgroundColor: 'transparent',
    },
    submitButton: {
        width: '100%',
        paddingVertical: ox(12),
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        alignItems: 'center',
    },
    submitButtonDisabled: {
        opacity: 0.45,
    },
    submitButtonText: {
        color: '#111827',
        fontSize: ox(14),
        fontWeight: '600',
    },
    footerActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        width: '100%',
    },
    footerBackButton: {
        flex: 1,
        paddingVertical: ox(12),
        paddingHorizontal: ox(18),
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.25)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    footerBackButtonText: {
        color: '#E5E7EB',
        fontSize: ox(14),
        fontWeight: '600',
    },
    footerPrimaryButton: {
        paddingVertical: ox(14),
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        alignItems: 'center',
        justifyContent: 'center',
    },
    loginSubmitButton: {
        marginTop: ox(8),
    },
    loginSubmitButtonText: {
        fontWeight: '700',
    },
    backButton: {
        flex: 1,
        paddingVertical: ox(10),
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        alignItems: 'center',
    },
    backButtonText: {
        color: '#111827',
        fontSize: ox(14),
        fontWeight: '600',
    },
    backLink: {
        alignItems: 'center',
        paddingVertical: ox(4),
    },
    backLinkText: {
        color: '#9CA3AF',
        fontSize: ox(14),
    },
    termsText: {
        fontSize: ox(12),
        color: '#9CA3AF',
        textAlign: 'center',
        marginTop: ox(16),
    },
    forgotModalCard: {
        margin: ox(24),
        marginTop: '40%',
        backgroundColor: SCREEN_CANVAS_BASE,
        borderRadius: ox(16),
        borderWidth: 1,
        borderColor: '#374151',
        padding: ox(16),
        gap: ox(12),
    },
    forgotTitle: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '700',
    },
    forgotHint: {
        color: '#9CA3AF',
        fontSize: ox(12),
        lineHeight: ox(16),
        marginBottom: ox(4),
    },
    forgotActions: {
        flexDirection: 'row',
        gap: ox(8),
    },
});









