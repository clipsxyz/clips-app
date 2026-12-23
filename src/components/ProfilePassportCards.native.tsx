import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import Avatar from './Avatar.native';
import Flag from './Flag.native';
import VerifiedBadge from './VerifiedBadge.native';
import PlaceAutocompleteField from './PlaceAutocompleteField.native';
import { fetchFollowers, fetchFollowing, mapLaravelUserToAppFields, updateAuthProfile } from '../api/client';
import { getFollowedUsers } from '../api/posts';
import { getAvatarForHandle } from '../api/users';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { nextHandleAfterNameChange, normalizeHandle as handleKey } from '../utils/gazetteerHandle';
import { rememberAccountTypeForHandle, renameUserHandleEverywhere } from '../api/posts';
import { fetchCitiesForRegion, fetchRegionsForCountry } from '../utils/googleMaps';
import { parsedPlaceFeedFromSuggestion } from '../utils/placeFeedLevels';
import type { LocationSuggestion } from '../api/locations';
import type { User } from '../types';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import { parseProfileBioLinkInput } from '../utils/profileBioLink';
import {
    profilePassportCard,
    profilePassportEditHub,
    profilePassportQuickAction,
    profileCardIconSurface,
    profilePassportCardsInset,
    profilePassportCardGap,
    profilePassportScrollInset,
} from '../theme/gazetteerAmbientNative';

export type ProfileCardId =
    | 'name'
    | 'bio'
    | 'link'
    | 'social'
    | 'personal'
    | 'account'
    | 'places'
    | 'location'
    | 'interests'
    | 'flag'
    | 'followers'
    | 'following';

const PROFILE_CARD_IMAGES: Partial<Record<ProfileCardId, number>> = {
    followers: require('../assets/profile-cards/followers.png'),
    following: require('../assets/profile-cards/following.png'),
    bio: require('../assets/profile-cards/bio.png'),
    social: require('../assets/profile-cards/social-links.png'),
    personal: require('../assets/profile-cards/travel-info.png'),
    location: require('../assets/profile-cards/location.png'),
    interests: require('../assets/profile-cards/interests.png'),
};

type Props = {
    navigation: any;
    isPrivate?: boolean;
    onPressPhoto?: () => void;
    /** Open a card from the parent (e.g. tapping the passport header name). */
    openCardRequest?: ProfileCardId | null;
    onOpenCardRequestHandled?: () => void;
    /**
     * Canonical audience counts from the profile header (live server values). When supplied they
     * win over the locally-fetched list lengths so every surface agrees.
     */
    followersCount?: number;
    followingCount?: number;
    /** Keep the field editors; hide the legacy Audience / Identity / Preferences card stack. */
    editorsOnly?: boolean;
};

const FLAG_ISO_OPTIONS = ['IE', 'GB', 'FR', 'ES', 'IT', 'DE', 'PT', 'NL', 'US', 'CA', 'BR', 'MX', 'AU', 'NZ', 'JP', 'CN', 'IN', 'PK', 'ZA', 'KE', 'EG', 'TR', 'RU', 'UA'];

const NATIONAL_OPTIONS = [
    'Ireland', 'United Kingdom', 'France', 'Germany', 'Spain', 'Italy', 'Netherlands', 'Belgium', 'Portugal', 'Greece',
    'Poland', 'Sweden', 'Austria', 'Switzerland', 'Denmark', 'Finland', 'Norway', 'United States', 'Canada', 'Mexico',
    'Brazil', 'Argentina', 'Australia', 'New Zealand', 'Japan', 'China', 'India', 'South Africa', 'Kenya', 'Nigeria',
];

function normalizeHandle(handle: string) {
    return handle.replace(/^@/, '').trim();
}

function ProfileCardImage({ cardId, icon }: { cardId: ProfileCardId; icon: string }) {
    const imageSource = PROFILE_CARD_IMAGES[cardId];
    const [imageFailed, setImageFailed] = useState(false);
    const showImage = Boolean(imageSource) && !imageFailed;

    return (
        <View style={styles.cardIconWrap}>
            {showImage ? (
                <Image
                    source={imageSource}
                    style={styles.cardImage}
                    resizeMode="contain"
                    onError={() => setImageFailed(true)}
                />
            ) : (
                <Icon name={icon} size={24} color="#4B5563" />
            )}
        </View>
    );
}

function ProfileCardButton({
    cardId,
    icon,
    title,
    subtitle,
    count,
    cardWidth,
    onPress,
}: {
    cardId: ProfileCardId;
    icon: string;
    title: string;
    subtitle?: string;
    count?: number;
    cardWidth: number;
    onPress: () => void;
}) {
    return (
        <Pressable style={{ width: cardWidth }} onPress={onPress}>
            {({ pressed }) => (
                <View style={[styles.card, pressed && styles.cardPressed]}>
                    <ProfileCardImage cardId={cardId} icon={icon} />
                    <Text style={styles.cardTitle}>{title}</Text>
                    {typeof count === 'number' ? (
                        <Text style={styles.cardCount}>{count}</Text>
                    ) : subtitle ? (
                        <Text style={styles.cardSubtitle} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    ) : null}
                </View>
            )}
        </Pressable>
    );
}

function SelectRow({
    label,
    value,
    placeholder,
    options,
    loading,
    disabled,
    onSelect,
    allowManual,
    manualValue,
    onManualChange,
}: {
    label: string;
    value: string;
    placeholder: string;
    options: string[];
    loading?: boolean;
    disabled?: boolean;
    onSelect: (v: string) => void;
    allowManual?: boolean;
    manualValue?: string;
    onManualChange?: (v: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [filter, setFilter] = useState('');

    const filtered = useMemo(() => {
        const q = filter.trim().toLowerCase();
        if (!q) return options;
        return options.filter((o) => o.toLowerCase().includes(q));
    }, [filter, options]);

    return (
        <View style={styles.fieldBlock}>
            <Text style={styles.fieldLabel}>{label}</Text>
            <TouchableOpacity
                style={[styles.selectTrigger, disabled && styles.selectTriggerDisabled]}
                onPress={() => !disabled && setOpen((v) => !v)}
                disabled={disabled}
            >
                <Text style={value ? styles.selectValue : styles.selectPlaceholder}>
                    {value || placeholder}
                </Text>
                {loading ? (
                    <ActivityIndicator size="small" color="#9CA3AF" />
                ) : (
                    <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#9CA3AF" />
                )}
            </TouchableOpacity>
            {open && !disabled ? (
                <View style={styles.selectPanel}>
                    {options.length > 8 ? (
                        <TextInput
                            style={styles.selectFilter}
                            value={filter}
                            onChangeText={setFilter}
                            placeholder="Search…"
                            placeholderTextColor="#6B7280"
                        />
                    ) : null}
                    <ScrollView style={styles.selectList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                        {filtered.map((opt) => (
                            <TouchableOpacity
                                key={opt}
                                style={[styles.selectOption, value === opt && styles.selectOptionActive]}
                                onPress={() => {
                                    onSelect(opt);
                                    setOpen(false);
                                    setFilter('');
                                }}
                            >
                                <Text style={styles.selectOptionText}>{opt}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </View>
            ) : null}
            {allowManual && !loading && options.length === 0 ? (
                <TextInput
                    style={styles.wordInput}
                    value={manualValue ?? value}
                    onChangeText={onManualChange}
                    placeholder={placeholder}
                    placeholderTextColor="#6B7280"
                />
            ) : null}
        </View>
    );
}

/** Web ProfilePage card grid + bottom-sheet editors (Passport parity). */
export default function ProfilePassportCards({
    navigation,
    isPrivate,
    onPressPhoto,
    openCardRequest,
    onOpenCardRequestHandled,
    followersCount: followersCountProp,
    followingCount: followingCountProp,
    editorsOnly = false,
}: Props) {
    const { user, login } = useAuth();
    const insets = useSafeAreaInsets();
    const { width: screenWidth } = useWindowDimensions();
    const cardWidth = useMemo(() => {
        const cardsAreaWidth =
            screenWidth - (profilePassportScrollInset + profilePassportCardsInset) * 2;
        return (cardsAreaWidth - profilePassportCardGap) / 2;
    }, [screenWidth]);
    const [selectedCard, setSelectedCard] = useState<ProfileCardId | null>(null);

    const [displayName, setDisplayName] = useState(user?.name || '');
    const [bio, setBio] = useState(user?.bio || '');
    const [emailDraft, setEmailDraft] = useState(user?.email || '');
    const [bioLink, setBioLink] = useState(user?.socialLinks?.website || '');
    const [socialLinks, setSocialLinks] = useState({
        website: user?.socialLinks?.website || '',
        x: user?.socialLinks?.x || '',
        instagram: user?.socialLinks?.instagram || '',
        tiktok: user?.socialLinks?.tiktok || '',
        podcast: user?.socialLinks?.podcast || '',
    });
    const [countryFlag, setCountryFlag] = useState(user?.countryFlag || '');
    const [interestsDraft, setInterestsDraft] = useState(user?.interests?.join(', ') || '');

    const [national, setNational] = useState(user?.national || '');
    const [regional, setRegional] = useState(user?.regional || '');
    const [local, setLocal] = useState(user?.local || '');
    const [regionalOptions, setRegionalOptions] = useState<string[]>([]);
    const [localOptions, setLocalOptions] = useState<string[]>([]);
    const [loadingRegions, setLoadingRegions] = useState(false);
    const [loadingCities, setLoadingCities] = useState(false);

    const [preferredLocations, setPreferredLocations] = useState<string[]>(user?.placesTraveled ?? []);
    const [preferredLocationQuery, setPreferredLocationQuery] = useState('');
    const [favouritePlaces, setFavouritePlaces] = useState<string[]>(user?.favouritePlaces ?? []);
    const [favouritePlaceQuery, setFavouritePlaceQuery] = useState('');
    const [accountType, setAccountType] = useState<'personal' | 'business' | 'general'>(
        user?.accountType === 'business' ? 'business' : user?.accountType === 'general' ? 'general' : 'personal',
    );

    const [followersCount, setFollowersCount] = useState(0);
    const [followingCount, setFollowingCount] = useState(0);
    const [followersList, setFollowersList] = useState<string[]>([]);
    const [followingList, setFollowingList] = useState<string[]>([]);
    const [loadingFollowers, setLoadingFollowers] = useState(false);
    const [loadingFollowing, setLoadingFollowing] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        setDisplayName(user?.name || '');
        setBio(user?.bio || '');
        setEmailDraft(user?.email || '');
        setBioLink(user?.socialLinks?.website || '');
        setSocialLinks({
            website: user?.socialLinks?.website || '',
            x: user?.socialLinks?.x || '',
            instagram: user?.socialLinks?.instagram || '',
            tiktok: user?.socialLinks?.tiktok || '',
            podcast: user?.socialLinks?.podcast || '',
        });
        setCountryFlag(user?.countryFlag || '');
        setInterestsDraft(user?.interests?.join(', ') || '');
        setNational(user?.national || '');
        setRegional(user?.regional || '');
        setLocal(user?.local || '');
        setPreferredLocations(user?.placesTraveled ?? []);
        setFavouritePlaces(user?.favouritePlaces ?? []);
        setAccountType(user?.accountType === 'business' ? 'business' : user?.accountType === 'general' ? 'general' : 'personal');
    }, [user]);

    useEffect(() => {
        if (!openCardRequest) return;
        setSelectedCard(openCardRequest);
        onOpenCardRequestHandled?.();
    }, [openCardRequest, onOpenCardRequestHandled]);

    const persistLaravelProfile = useCallback(
        async (patch: Parameters<typeof updateAuthProfile>[0]): Promise<boolean> => {
            if (!isLaravelApiEnabled() || !user) return false;
            try {
                const apiUser = await updateAuthProfile(patch);
                const fromApi = mapLaravelUserToAppFields(apiUser as Record<string, unknown>);
                const next: User = { ...user };
                for (const [key, val] of Object.entries(fromApi)) {
                    if (key === 'interests' && Array.isArray(val)) {
                        next.interests = val.length > 0 ? val.filter((item) => typeof item === 'string') : undefined;
                        continue;
                    }
                    if (key === 'countryFlag') {
                        next.countryFlag = typeof val === 'string' && val.trim() ? val.trim() : undefined;
                        continue;
                    }
                    if (key === 'socialLinks') {
                        next.socialLinks =
                            val && typeof val === 'object' && Object.keys(val as object).length > 0
                                ? (val as User['socialLinks'])
                                : undefined;
                        continue;
                    }
                    if (val === undefined || val === null) continue;
                    if (key === 'placesTraveled' && Array.isArray(val)) {
                        next.placesTraveled = val.length > 0 ? val : undefined;
                        continue;
                    }
                    if (key === 'favouritePlaces' && Array.isArray(val)) {
                        next.favouritePlaces = val.length > 0 ? val : undefined;
                        continue;
                    }
                    (next as Record<string, unknown>)[key] = val;
                }
                if (patch.account_type) next.accountType = patch.account_type;
                login(next);
                return true;
            } catch (error) {
                console.warn('persistLaravelProfile failed:', error);
                return false;
            }
        },
        [login, user],
    );

    const refreshFollowing = useCallback(async () => {
        if (!user?.id) {
            setFollowingCount(0);
            setFollowingList([]);
            return;
        }
        const localHandles = await getFollowedUsers(String(user.id)).catch(() => [] as string[]);
        let handles: string[] = localHandles;
        let liveFetchFailed = false;
        if (user?.handle && isLaravelApiEnabled()) {
            try {
                // Live source of truth from /api/users/{handle}/following (mirrors the DB, not
                // AsyncStorage), merged with the local cache so offline rows still appear.
                const res: any = await fetchFollowing(user.handle, 0, 200);
                const list = Array.isArray(res?.items)
                    ? res.items
                    : res?.data ?? res?.following ?? [];
                const apiHandles = list
                    .map((u: any) => u?.handle ?? u?.user_handle ?? String(u))
                    .filter(Boolean);
                if (apiHandles.length > 0) {
                    handles = [...new Set([...apiHandles, ...localHandles])];
                }
            } catch (err) {
                liveFetchFailed = true;
                console.warn('refreshFollowing: live fetch failed, using local list', err);
            }
        }
        // A transient failure with no cached rows must not regress the card to 0.
        if (liveFetchFailed && handles.length === 0) {
            setFollowingList((prev) => (prev.length > 0 ? prev : handles));
            setFollowingCount((prev) => (prev > 0 ? prev : handles.length));
            return;
        }
        setFollowingList(handles);
        setFollowingCount(handles.length);
    }, [user?.id, user?.handle]);

    const refreshFollowers = useCallback(async () => {
        if (!user?.handle || !isLaravelApiEnabled()) {
            setFollowersCount(0);
            setFollowersList([]);
            return;
        }
        try {
            const res: any = await fetchFollowers(user.handle, 0, 200);
            const list = Array.isArray(res?.items)
                ? res.items
                : res?.data ?? res?.followers ?? [];
            const handles = list
                .map((u: any) => u?.handle ?? u?.user_handle ?? String(u))
                .filter(Boolean);
            setFollowersList(handles);
            setFollowersCount(handles.length);
        } catch (err) {
            // Preserve the last-known list/count so a transient outage doesn't blank the card.
            console.warn('refreshFollowers: live fetch failed, keeping last known count', err);
        }
    }, [user?.handle]);

    useEffect(() => {
        void refreshFollowing();
        void refreshFollowers();
    }, [refreshFollowers, refreshFollowing]);

    useEffect(() => {
        if (selectedCard !== 'location') return;
        if (!national) {
            setRegionalOptions([]);
            setLocalOptions([]);
            return;
        }
        setLoadingRegions(true);
        setRegionalOptions([]);
        if (user?.national !== national) {
            setRegional('');
            setLocal('');
            setLocalOptions([]);
        }
        void fetchRegionsForCountry(national)
            .then((regions) => setRegionalOptions(regions.map((r) => r.name)))
            .catch(() => setRegionalOptions([]))
            .finally(() => setLoadingRegions(false));
    }, [national, selectedCard, user?.national]);

    useEffect(() => {
        if (selectedCard !== 'location') return;
        if (!regional || !national) {
            setLocalOptions([]);
            return;
        }
        setLoadingCities(true);
        setLocalOptions([]);
        if (user?.regional !== regional) setLocal('');
        void fetchCitiesForRegion(regional, national)
            .then((areas) => setLocalOptions(areas.map((c) => c.name)))
            .catch(() => setLocalOptions([]))
            .finally(() => setLoadingCities(false));
    }, [regional, national, selectedCard, user?.regional]);

    useEffect(() => {
        if (selectedCard === 'following') {
            setLoadingFollowing(true);
            void refreshFollowing().finally(() => setLoadingFollowing(false));
        }
        if (selectedCard === 'followers') {
            setLoadingFollowers(true);
            void refreshFollowers().finally(() => setLoadingFollowers(false));
        }
    }, [selectedCard, refreshFollowers, refreshFollowing]);

    const addNamedPlace = (
        suggestion: LocationSuggestion,
        current: string[],
        setList: React.Dispatch<React.SetStateAction<string[]>>,
        clearQuery: () => void,
    ) => {
        const parsed = parsedPlaceFeedFromSuggestion(suggestion);
        const label = parsed.displayName || parsed.local || suggestion.name.split(',')[0].trim();
        if (!label) return;
        setList((prev) => {
            if (prev.some((p) => p.toLowerCase() === label.toLowerCase())) return prev;
            if (prev.length >= 12) return prev;
            return [...prev, label];
        });
        clearQuery();
        void current;
    };

    const addPreferredLocation = (suggestion: LocationSuggestion) => {
        addNamedPlace(suggestion, preferredLocations, setPreferredLocations, () => setPreferredLocationQuery(''));
    };

    const addFavouritePlace = (suggestion: LocationSuggestion) => {
        addNamedPlace(suggestion, favouritePlaces, setFavouritePlaces, () => setFavouritePlaceQuery(''));
    };

    const openProfile = (handle: string) => {
        setSelectedCard(null);
        navigation.navigate('ViewProfile', { handle: normalizeHandle(handle) });
    };

    const cardTitle = (id: ProfileCardId) => {
        switch (id) {
            case 'name':
                return 'Edit name';
            case 'bio':
                return 'Edit Bio';
            case 'link':
                return 'Link';
            case 'social':
                return 'Social Links';
            case 'personal':
                return 'Account & preferred locations';
            case 'account':
                return 'Account type';
            case 'places':
                return 'Places';
            case 'location':
                return 'Location Settings';
            case 'interests':
                return 'Interests';
            case 'flag':
                return 'Country Flag';
            case 'followers':
                return 'Followers';
            case 'following':
                return 'Following';
            default:
                return '';
        }
    };

    const saveDisplayName = async () => {
        if (!user) return;
        const nextName = displayName.trim();
        if (!nextName || nextName.length > 100) return;
        const oldHandle = String(user.handle || '');
        const nextHandle = nextHandleAfterNameChange({
            displayName: nextName,
            currentHandle: oldHandle,
            regional: user.regional,
            local: user.local,
        });
        const handleChanging =
            Boolean(oldHandle) &&
            handleKey(oldHandle) !== handleKey(nextHandle);
        setSaving(true);
        try {
            const ok = await persistLaravelProfile({
                display_name: nextName,
                ...(handleChanging ? { handle: nextHandle } : {}),
            });
            if (handleChanging) {
                await renameUserHandleEverywhere(oldHandle, nextHandle);
            }
            if (!ok) {
                login({
                    ...user,
                    name: nextName,
                    ...(handleChanging ? { handle: nextHandle } : {}),
                });
            } else if (handleChanging && handleKey(user.handle || '') !== handleKey(nextHandle)) {
                // API may return updated handle via persistLaravelProfile → login; ensure local rewrite happened.
                login({ ...user, name: nextName, handle: nextHandle });
            }
        } catch {
            if (handleChanging) {
                await renameUserHandleEverywhere(oldHandle, nextHandle);
            }
            login({
                ...user,
                name: nextName,
                ...(handleChanging ? { handle: nextHandle } : {}),
            });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveBio = async () => {
        if (!user) return;
        const bioTrim = bio.trim();
        const emailTrim = emailDraft.trim().toLowerCase();
        if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
            gazetteerAlert('Invalid email', 'Enter the email you use to sign in.');
            return;
        }
        setSaving(true);
        try {
            const patch: { bio: string | null; email?: string } = { bio: bioTrim || null };
            if (emailTrim !== String(user.email || '').trim().toLowerCase()) {
                patch.email = emailTrim;
            }
            const ok = await persistLaravelProfile(patch);
            if (!ok) {
                if (isLaravelApiEnabled()) {
                    gazetteerAlert('Could not save', 'That email may already be in use. Try another address.');
                    return;
                }
                login({ ...user, bio: bioTrim || undefined, email: emailTrim });
            }
        } catch {
            if (isLaravelApiEnabled()) {
                gazetteerAlert('Could not save', 'Could not update your profile. Try again.');
                return;
            }
            login({ ...user, bio: bioTrim || undefined, email: emailTrim });
        } finally {
            setSaving(false);
        }
        setSelectedCard(null);
    };

    const persistSocialLinks = async (nextSocial: NonNullable<User['socialLinks']>) => {
        if (!user) return false;
        const hasAny = Object.values(nextSocial).some(Boolean);
        const payload = hasAny ? nextSocial : {};
        try {
            const ok = await persistLaravelProfile({ social_links: payload });
            if (!ok) login({ ...user, socialLinks: hasAny ? nextSocial : undefined });
            return true;
        } catch {
            login({ ...user, socialLinks: hasAny ? nextSocial : undefined });
            return true;
        }
    };

    const saveLink = async () => {
        if (!user) return;
        const parsed = parseProfileBioLinkInput(bioLink);
        if (!parsed.ok) {
            gazetteerAlert('Invalid link', 'Enter a valid website URL.');
            return;
        }
        setSaving(true);
        const nextSocial = {
            ...(user.socialLinks || {}),
            website: parsed.value,
        };
        if (!parsed.value) delete nextSocial.website;
        try {
            await persistSocialLinks(nextSocial);
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveSocial = async () => {
        if (!user) return;
        const parsedWebsite = parseProfileBioLinkInput(socialLinks.website);
        if (!parsedWebsite.ok) {
            gazetteerAlert('Invalid link', 'Enter a valid website URL.');
            return;
        }
        setSaving(true);
        const nextSocial = {
            website: parsedWebsite.value,
            x: socialLinks.x.trim() || undefined,
            instagram: socialLinks.instagram.trim() || undefined,
            tiktok: socialLinks.tiktok.trim() || undefined,
            podcast: socialLinks.podcast.trim() || undefined,
        };
        try {
            await persistSocialLinks(nextSocial);
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const savePersonal = async () => {
        if (!user) return;
        setSaving(true);
        const places = preferredLocations.slice(0, 12);
        try {
            await persistLaravelProfile({
                places_traveled: places,
                account_type: accountType,
                is_business: accountType === 'business',
            });
            // Always refresh local session so Business/Personal badge updates immediately.
            login({
                ...user,
                placesTraveled: places.length ? places : undefined,
                accountType,
            });
        } catch {
            login({
                ...user,
                placesTraveled: places.length ? places : undefined,
                accountType,
            });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveAccountType = async () => {
        if (!user) return;
        setSaving(true);
        try {
            const ok = await persistLaravelProfile({
                account_type: accountType,
                is_business: accountType === 'business',
            });
            if (!ok) login({ ...user, accountType });
            rememberAccountTypeForHandle(user.handle, accountType);
        } catch {
            login({ ...user, accountType });
            rememberAccountTypeForHandle(user.handle, accountType);
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const savePlaces = async () => {
        if (!user) return;
        setSaving(true);
        const traveled = preferredLocations.slice(0, 12);
        const favourites = favouritePlaces.slice(0, 12);
        try {
            await persistLaravelProfile({
                places_traveled: traveled,
                favourite_places: favourites,
            });
            login({
                ...user,
                placesTraveled: traveled.length ? traveled : undefined,
                favouritePlaces: favourites.length ? favourites : undefined,
            });
        } catch {
            login({
                ...user,
                placesTraveled: traveled.length ? traveled : undefined,
                favouritePlaces: favourites.length ? favourites : undefined,
            });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveLocation = async () => {
        if (!user) return;
        if (!national || !regional || !local) return;
        setSaving(true);
        try {
            const ok = await persistLaravelProfile({
                location_local: local,
                location_regional: regional,
                location_national: national,
            });
            if (!ok) login({ ...user, national, regional, local });
        } catch {
            login({ ...user, national, regional, local });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveInterests = async () => {
        if (!user) return;
        const interests = interestsDraft
            .split(',')
            .map((i) => i.trim())
            .filter(Boolean);
        setSaving(true);
        try {
            const ok = await persistLaravelProfile({ interests });
            if (!ok) login({ ...user, interests: interests.length ? interests : undefined });
        } catch {
            login({ ...user, interests: interests.length ? interests : undefined });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const saveFlag = async () => {
        if (!user) return;
        const nextFlag = countryFlag.trim();
        setSaving(true);
        try {
            const ok = await persistLaravelProfile({ country_flag: nextFlag || null });
            if (!ok) login({ ...user, countryFlag: nextFlag || undefined });
        } catch {
            login({ ...user, countryFlag: nextFlag || undefined });
        } finally {
            setSaving(false);
            setSelectedCard(null);
        }
    };

    const renderSheetBody = () => {
        if (!selectedCard) return null;

        if (selectedCard === 'followers') {
            return loadingFollowers ? (
                <ActivityIndicator color="#f472b6" style={styles.loader} />
            ) : followersList.length === 0 ? (
                <Text style={styles.emptyListText}>No followers yet</Text>
            ) : (
                followersList.map((handle) => (
                    <TouchableOpacity key={handle} style={styles.personRow} onPress={() => openProfile(handle)}>
                        <Avatar src={getAvatarForHandle(handle)} name={handle} size={36} />
                        <Text style={styles.personHandle}>{handle}</Text>
                    </TouchableOpacity>
                ))
            );
        }

        if (selectedCard === 'following') {
            return loadingFollowing ? (
                <ActivityIndicator color="#f472b6" style={styles.loader} />
            ) : followingList.length === 0 ? (
                <Text style={styles.emptyListText}>Not following anyone yet</Text>
            ) : (
                followingList.map((handle) => (
                    <TouchableOpacity key={handle} style={styles.personRow} onPress={() => openProfile(handle)}>
                        <Avatar src={getAvatarForHandle(handle)} name={handle} size={36} />
                        <Text style={styles.personHandle}>{handle}</Text>
                    </TouchableOpacity>
                ))
            );
        }

        if (selectedCard === 'name') {
            const trimmed = displayName.trim();
            const invalid = !trimmed || trimmed.length > 100;
            return (
                <>
                    <View style={styles.placesSectionCard}>
                        <Text style={styles.placesSectionTitle}>Display name</Text>
                        <TextInput
                            style={[styles.placesSearchInput, styles.placesEditorInput]}
                            value={displayName}
                            onChangeText={setDisplayName}
                            placeholder="Your name"
                            placeholderTextColor="#6B7280"
                            maxLength={100}
                            autoCapitalize="words"
                            autoCorrect={false}
                        />
                        <Text style={styles.placesSectionHint}>
                            Shown on your passport and across Gazetteer. Your @handle updates with this name. {trimmed.length}/100
                        </Text>
                        {user?.handle ? (
                            <>
                                <Text style={[styles.placesSectionTitle, styles.fieldSpaced]}>Handle preview</Text>
                                <TextInput
                                    style={[styles.placesSearchInput, styles.placesEditorInput, styles.inputDisabled]}
                                    value={`@${nextHandleAfterNameChange({
                                        displayName: trimmed || displayName,
                                        currentHandle: user.handle,
                                        regional: user.regional,
                                        local: user.local,
                                    })}`}
                                    editable={false}
                                />
                                <Text style={styles.placesSectionHint}>
                                    Saving renames your handle everywhere (feed, posts, profile)
                                </Text>
                            </>
                        ) : null}
                    </View>
                    <TouchableOpacity
                        style={[styles.saveBtn, invalid && styles.saveBtnDisabled]}
                        onPress={() => void saveDisplayName()}
                        disabled={saving || invalid}
                    >
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save name</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'bio') {
            return (
                <>
                    <View style={styles.placesSectionCard}>
                        <Text style={styles.placesSectionTitle}>Bio</Text>
                        <TextInput
                            style={[styles.placesSearchInput, styles.placesEditorInput, styles.textArea]}
                            value={bio}
                            onChangeText={setBio}
                            placeholder="Tell us about yourself..."
                            placeholderTextColor="#6B7280"
                            multiline
                            maxLength={220}
                        />
                        <Text style={styles.placesSectionHint}>This will be visible on your profile</Text>
                    </View>
                    <View style={styles.placesSectionCard}>
                        <Text style={styles.placesSectionTitle}>Email</Text>
                        <TextInput
                            style={[styles.placesSearchInput, styles.placesEditorInput]}
                            value={emailDraft}
                            onChangeText={setEmailDraft}
                            placeholder="you@email.com"
                            placeholderTextColor="#6B7280"
                            keyboardType="email-address"
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="email"
                            textContentType="emailAddress"
                        />
                        <Text style={styles.placesSectionHint}>This is the email you use to sign in</Text>
                    </View>
                    <TouchableOpacity style={styles.saveBtn} onPress={() => void saveBio()} disabled={saving}>
                        {saving ? <ActivityIndicator color="#111827" /> : <Text style={styles.saveBtnText}>Save Bio</Text>}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'link') {
            return (
                <>
                    <View style={styles.placesSectionCard}>
                        <Text style={styles.placesSectionTitle}>Website</Text>
                        <TextInput
                            style={[styles.placesSearchInput, styles.placesEditorInput]}
                            value={bioLink}
                            onChangeText={setBioLink}
                            placeholder="linktr.ee/yourname"
                            placeholderTextColor="#6B7280"
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                        />
                        <Text style={styles.placesSectionHint}>Leave empty to remove the link from your profile</Text>
                    </View>
                    <TouchableOpacity style={styles.saveBtn} onPress={() => void saveLink()} disabled={saving}>
                        {saving ? <ActivityIndicator color="#111827" /> : <Text style={styles.saveBtnText}>Save Link</Text>}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'social') {
            const fields: Array<{ key: keyof typeof socialLinks; label: string; placeholder: string }> = [
                { key: 'website', label: 'Website', placeholder: 'https://example.com' },
                { key: 'x', label: 'X (Twitter)', placeholder: '@username' },
                { key: 'instagram', label: 'Instagram', placeholder: '@username' },
                { key: 'tiktok', label: 'TikTok', placeholder: '@username' },
                { key: 'podcast', label: 'Podcast', placeholder: 'https://open.spotify.com/show/...' },
            ];
            return (
                <>
                    {fields.map((f) => (
                        <View key={f.key} style={styles.placesSectionCard}>
                            <Text style={styles.placesSectionTitle}>{f.label}</Text>
                            <TextInput
                                style={[styles.placesSearchInput, styles.placesEditorInput]}
                                value={socialLinks[f.key]}
                                onChangeText={(v) => setSocialLinks((prev) => ({ ...prev, [f.key]: v }))}
                                placeholder={f.placeholder}
                                placeholderTextColor="#6B7280"
                                autoCapitalize="none"
                                autoCorrect={false}
                                keyboardType={f.key === 'website' || f.key === 'podcast' ? 'url' : 'default'}
                            />
                        </View>
                    ))}
                    <TouchableOpacity style={styles.saveBtn} onPress={() => void saveSocial()} disabled={saving}>
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save Social Links</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'places') {
            const placeGroup = (
                title: string,
                hint: string,
                icon: 'airplane-outline' | 'heart-outline',
                query: string,
                onQuery: (value: string) => void,
                onPick: (suggestion: LocationSuggestion) => void,
                items: string[],
                onRemove: (place: string) => void,
            ) => (
                <View style={styles.placesSectionCard}>
                    <View style={styles.placesSectionHeader}>
                        <View style={styles.placesSectionTitleRow}>
                            <Icon name={icon} size={16} color="#FFFFFF" />
                            <Text style={styles.placesSectionTitle}>{title}</Text>
                        </View>
                        <View style={styles.placesCountBadge}>
                            <Text style={styles.placesCountBadgeText}>{items.length} / 12</Text>
                        </View>
                    </View>
                    <Text style={styles.placesSectionHint}>{hint}</Text>
                    <PlaceAutocompleteField
                        value={query}
                        onChange={onQuery}
                        onSelectSuggestion={onPick}
                        mode="location"
                        showIcon
                        placeholder="Search a city or place"
                        inputStyle={styles.placesSearchInput}
                    />
                    {items.length > 0 ? (
                        <View style={styles.placesChipRow}>
                            {items.map((place) => (
                                <View key={place} style={styles.placesChip}>
                                    <Text style={styles.placesChipText}>{place}</Text>
                                    <TouchableOpacity
                                        onPress={() => onRemove(place)}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        accessibilityLabel={`Remove ${place}`}
                                    >
                                        <Icon name="close" size={14} color="rgba(255,255,255,0.72)" />
                                    </TouchableOpacity>
                                </View>
                            ))}
                        </View>
                    ) : null}
                </View>
            );
            return (
                <>
                    {placeGroup(
                        'Places traveled',
                        'Cities and places you have been. Visitors see this list on your Places pill.',
                        'airplane-outline',
                        preferredLocationQuery,
                        setPreferredLocationQuery,
                        addPreferredLocation,
                        preferredLocations,
                        (place) => setPreferredLocations((prev) => prev.filter((p) => p !== place)),
                    )}
                    {placeGroup(
                        'Favourite places',
                        'Places you want to highlight. Visitors see these under the same Places pill.',
                        'heart-outline',
                        favouritePlaceQuery,
                        setFavouritePlaceQuery,
                        addFavouritePlace,
                        favouritePlaces,
                        (place) => setFavouritePlaces((prev) => prev.filter((p) => p !== place)),
                    )}
                    <TouchableOpacity style={styles.saveBtn} onPress={() => void savePlaces()} disabled={saving}>
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save places</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'account') {
            const choices = [
                { type: 'personal' as const, label: 'Creator', detail: 'Share videos, stories and build a following' },
                { type: 'business' as const, label: 'Business', detail: 'Promote your venue, brand or local spot' },
                { type: 'general' as const, label: 'General', detail: "Explore places and post what's happening" },
            ];
            return (
                <>
                    <View style={styles.placesSectionCard}>
                        <Text style={styles.placesSectionHint}>
                            Your tick and account chip update everywhere you appear.
                        </Text>
                        <View style={styles.accountChoiceList}>
                            {choices.map((choice) => {
                                const selected = accountType === choice.type;
                                return (
                                    <TouchableOpacity
                                        key={choice.type}
                                        style={[styles.accountChoice, selected && styles.accountChoiceOn]}
                                        onPress={() => setAccountType(choice.type)}
                                        activeOpacity={0.85}
                                    >
                                        <VerifiedBadge accountType={choice.type} size={22} />
                                        <View style={styles.accountChoiceCopy}>
                                            <Text style={styles.accountChoiceTitle}>{choice.label}</Text>
                                            <Text style={styles.accountChoiceDetail}>{choice.detail}</Text>
                                        </View>
                                        {selected ? <Icon name="checkmark" size={18} color="#FFFFFF" /> : null}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    </View>
                    <TouchableOpacity style={styles.saveBtn} onPress={() => void saveAccountType()} disabled={saving}>
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save account type</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'personal') {
            return (
                <>
                    <Text style={styles.fieldLabel}>Account Type</Text>
                    <View style={styles.accountTypeRow}>
                        {(['personal', 'business', 'general'] as const).map((type) => (
                            <TouchableOpacity
                                key={type}
                                style={[styles.accountTypeBtn, accountType === type && styles.accountTypeBtnActive]}
                                onPress={() => setAccountType(type)}
                            >
                                <Text
                                    style={[
                                        styles.accountTypeBtnText,
                                        accountType === type && styles.accountTypeBtnTextActive,
                                    ]}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                >
                                    {type === 'business' ? 'Business' : type === 'general' ? 'General' : 'Creator'}
                                </Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                    <Text style={styles.fieldHint}>Business accounts are eligible for local business suggestion cards.</Text>

                    <Text style={[styles.fieldLabel, styles.fieldSpaced]}>Preferred locations for suggestions</Text>
                    <Text style={styles.fieldHint}>
                        Optional — places you like or have visited. Your main feed still follows your home location.
                    </Text>
                    <PlaceAutocompleteField
                        value={preferredLocationQuery}
                        onChange={setPreferredLocationQuery}
                        onSelectSuggestion={addPreferredLocation}
                        mode="location"
                        showIcon
                        placeholder="Search city or neighborhood"
                        inputStyle={styles.wordInput}
                    />
                    {preferredLocations.length > 0 ? (
                        <View style={styles.chipRow}>
                            {preferredLocations.map((place) => (
                                <View key={place} style={styles.chip}>
                                    <Text style={styles.chipText}>{place}</Text>
                                    <TouchableOpacity
                                        onPress={() => setPreferredLocations((prev) => prev.filter((p) => p !== place))}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    >
                                        <Icon name="close" size={14} color="#9CA3AF" />
                                    </TouchableOpacity>
                                </View>
                            ))}
                        </View>
                    ) : null}
                    <Text style={styles.fieldHint}>{preferredLocations.length}/12 added. Pick from search suggestions.</Text>

                    <TouchableOpacity style={styles.saveBtn} onPress={() => void savePersonal()} disabled={saving}>
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save preferences</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'location') {
            return (
                <>
                    <SelectRow
                        label="Country"
                        value={national}
                        placeholder="Select a country"
                        options={NATIONAL_OPTIONS}
                        onSelect={setNational}
                    />
                    <SelectRow
                        label="Region / State"
                        value={regional}
                        placeholder="Select a region"
                        options={regionalOptions}
                        loading={loadingRegions}
                        disabled={!national}
                        onSelect={setRegional}
                        allowManual
                        manualValue={regional}
                        onManualChange={setRegional}
                    />
                    <SelectRow
                        label="Local area"
                        value={local}
                        placeholder="Select a local area"
                        options={localOptions}
                        loading={loadingCities}
                        disabled={!regional}
                        onSelect={setLocal}
                        allowManual
                        manualValue={local}
                        onManualChange={setLocal}
                    />
                    <TouchableOpacity
                        style={[styles.saveBtn, (!national || !regional || !local) && styles.saveBtnDisabled]}
                        onPress={() => void saveLocation()}
                        disabled={saving || !national || !regional || !local}
                    >
                        {saving ? (
                            <ActivityIndicator color="#111827" />
                        ) : (
                            <Text style={styles.saveBtnText}>Save Location</Text>
                        )}
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'interests') {
            return (
                <>
                    <Text style={styles.fieldLabel}>Interests (comma-separated)</Text>
                    <TextInput
                        style={styles.wordInput}
                        value={interestsDraft}
                        onChangeText={setInterestsDraft}
                        placeholder="e.g., Technology, Travel, Food"
                        placeholderTextColor="#6B7280"
                    />
                    <Text style={styles.fieldHint}>Separate multiple interests with commas</Text>
                    {user?.interests && user.interests.length > 0 ? (
                        <View style={styles.chipRow}>
                            {user.interests.map((interest, index) => (
                                <View key={`${interest}-${index}`} style={styles.interestChip}>
                                    <Text style={styles.interestChipText}>{interest}</Text>
                                </View>
                            ))}
                        </View>
                    ) : null}
                    <TouchableOpacity style={styles.saveBtn} onPress={saveInterests}>
                        <Text style={styles.saveBtnText}>Save Interests</Text>
                    </TouchableOpacity>
                </>
            );
        }

        if (selectedCard === 'flag') {
            return (
                <>
                    <Text style={styles.fieldLabel}>Pick a flag</Text>
                    <View style={styles.flagGrid}>
                        {FLAG_ISO_OPTIONS.map((f) => (
                            <TouchableOpacity
                                key={f}
                                style={[styles.flagCell, countryFlag === f && styles.flagCellActive]}
                                onPress={() => setCountryFlag(f)}
                            >
                                <Flag value={f} size={24} />
                            </TouchableOpacity>
                        ))}
                    </View>
                    <Text style={[styles.fieldLabel, styles.fieldSpaced]}>Or paste your flag emoji</Text>
                    <TextInput
                        style={[styles.wordInput, styles.flagEmojiInput]}
                        value={countryFlag}
                        onChangeText={setCountryFlag}
                        maxLength={8}
                        placeholder="🇮🇪"
                        placeholderTextColor="#6B7280"
                    />
                    <Text style={styles.fieldHint}>This flag shows beside your handle on feed and profile.</Text>
                    <TouchableOpacity style={styles.saveBtn} onPress={saveFlag}>
                        <Text style={styles.saveBtnText}>Save Flag</Text>
                    </TouchableOpacity>
                </>
            );
        }

        return null;
    };

    if (!user) return null;

    const discoverEditor =
        selectedCard === 'places' ||
        selectedCard === 'name' ||
        selectedCard === 'bio' ||
        selectedCard === 'link' ||
        selectedCard === 'social' ||
        selectedCard === 'account';
    const editorModal = (
            <Modal visible={selectedCard !== null} animationType="slide" transparent onRequestClose={() => setSelectedCard(null)}>
                <View style={styles.modalOverlay}>
                    <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSelectedCard(null)} />
                    <View style={discoverEditor ? styles.placesModalSheet : styles.modalSheet}>
                        {discoverEditor ? (
                            <LinearGradient
                                colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                                locations={[0, 0.65, 0.84, 1]}
                                start={{ x: 0.5, y: 0 }}
                                end={{ x: 0.5, y: 1 }}
                                pointerEvents="none"
                                style={StyleSheet.absoluteFill}
                            />
                        ) : null}
                        <View style={discoverEditor ? styles.placesModalHandle : styles.modalHandle} />
                        <View style={discoverEditor ? styles.placesModalHeader : styles.modalHeader}>
                            <Text style={discoverEditor ? styles.placesModalTitle : styles.modalTitle}>
                                {selectedCard ? cardTitle(selectedCard) : ''}
                            </Text>
                            <TouchableOpacity
                                onPress={() => setSelectedCard(null)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={discoverEditor ? styles.placesModalClose : undefined}
                                accessibilityLabel="Close"
                            >
                                <Icon name="close" size={discoverEditor ? 18 : 24} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                        <ScrollView
                            style={discoverEditor ? styles.placesModalBody : styles.modalBody}
                            contentContainerStyle={
                                discoverEditor
                                    ? { paddingBottom: Math.max(insets.bottom, 16) + 12 }
                                    : undefined
                            }
                            keyboardShouldPersistTaps="handled"
                        >
                            {renderSheetBody()}
                        </ScrollView>
                    </View>
                </View>
            </Modal>
    );

    if (editorsOnly) {
        return <View>{editorModal}</View>;
    }

    return (
        <View style={styles.wrap}>
            {isPrivate ? (
                <View style={styles.privateNoteRow}>
                    <Icon name="lock-closed" size={12} color="#FBBF24" />
                    <Text style={styles.privateNote}>Your profile is private</Text>
                </View>
            ) : null}

            <View style={styles.editHubWrap}>
                <View style={styles.editHub}>
                <View style={styles.editHubHeader}>
                    <View style={styles.editHubTitles}>
                        <Text style={styles.editHubTitle}>Edit Profile</Text>
                        <Text style={styles.editHubSubtitle}>Quickly update your identity and profile presence.</Text>
                    </View>
                </View>
                <View style={styles.quickGrid}>
                    <TouchableOpacity style={styles.quickBtn} onPress={() => setSelectedCard('name')}>
                        <Icon name="person-outline" size={16} color="#FFFFFF" />
                        <Text style={styles.quickBtnText}>Name</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quickBtn} onPress={onPressPhoto}>
                        <Icon name="camera-outline" size={16} color="#FFFFFF" />
                        <Text style={styles.quickBtnText}>Change Photo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quickBtn} onPress={() => setSelectedCard('bio')}>
                        <Icon name="create-outline" size={16} color="#FFFFFF" />
                        <Text style={styles.quickBtnText}>Bio</Text>
                    </TouchableOpacity>
                </View>
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionLabel}>Audience</Text>
                <View style={styles.cardRow}>
                    <ProfileCardButton
                        cardId="followers"
                        icon="people-outline"
                        title="Followers"
                        count={followersCountProp ?? followersCount}
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('followers')}
                    />
                    <ProfileCardButton
                        cardId="following"
                        icon="person-add-outline"
                        title="Following"
                        count={followingCountProp ?? followingCount}
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('following')}
                    />
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionLabel}>Identity</Text>
                <View style={styles.cardRow}>
                    <ProfileCardButton
                        cardId="name"
                        icon="person-outline"
                        title="Name"
                        subtitle={displayName.trim() || 'Add your name'}
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('name')}
                    />
                    <ProfileCardButton
                        cardId="bio"
                        icon="create-outline"
                        title="Bio"
                        subtitle={bio ? 'Edit bio' : 'Add bio'}
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('bio')}
                    />
                    <ProfileCardButton
                        cardId="social"
                        icon="link-outline"
                        title="Social Links"
                        subtitle="Add links"
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('social')}
                    />
                    <ProfileCardButton
                        cardId="location"
                        icon="location-outline"
                        title="Location"
                        subtitle="Set location"
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('location')}
                    />
                    <ProfileCardButton
                        cardId="flag"
                        icon="globe-outline"
                        title="Country Flag"
                        subtitle="Select flag"
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('flag')}
                    />
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionLabel}>Preferences</Text>
                <View style={styles.cardRow}>
                    <ProfileCardButton
                        cardId="personal"
                        icon={accountType === 'business' ? 'storefront-outline' : accountType === 'general' ? 'people-outline' : 'person-outline'}
                        title="Preferences"
                        subtitle={accountType === 'business' ? 'Business account' : accountType === 'general' ? 'General account' : 'Creator account'}
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('personal')}
                    />
                    <ProfileCardButton
                        cardId="interests"
                        icon="heart-outline"
                        title="Interests"
                        subtitle="Add interests"
                        cardWidth={cardWidth}
                        onPress={() => setSelectedCard('interests')}
                    />
                </View>
            </View>

            {editorModal}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        paddingHorizontal: profilePassportCardsInset,
        paddingTop: 16,
        paddingBottom: 8,
        backgroundColor: 'transparent',
    },
    editHubWrap: {
        marginBottom: 16,
    },
    privateNoteRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        marginBottom: 12,
    },
    privateNote: {
        textAlign: 'center',
        color: '#FBBF24',
        fontSize: 12,
    },
    editHub: {
        ...profilePassportEditHub,
        padding: 12,
    },
    editHubHeader: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 12,
    },
    editHubTitles: { flex: 1 },
    editHubTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
    editHubSubtitle: { color: '#9CA3AF', fontSize: 12, marginTop: 2 },
    quickGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 12,
    },
    quickBtn: {
        width: '48%',
        flexGrow: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        ...profilePassportQuickAction,
    },
    quickBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
    section: {
        marginBottom: 16,
        gap: 8,
    },
    sectionLabel: {
        color: '#6B7280',
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.76,
        textTransform: 'uppercase',
        paddingHorizontal: 4,
    },
    cardRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: profilePassportCardGap,
    },
    cardPressed: {
        borderColor: 'rgba(255, 255, 255, 0.28)',
        backgroundColor: '#0a1226',
    },
    card: {
        ...profilePassportCard,
        padding: 16,
        alignItems: 'center',
        gap: 12,
        minHeight: 132,
    },
    cardIconWrap: {
        ...profileCardIconSurface,
    },
    cardImage: {
        width: 48,
        height: 48,
    },
    cardTitle: { color: '#F3F4F6', fontSize: 14, fontWeight: '600', textAlign: 'center' },
    cardSubtitle: { color: '#9CA3AF', fontSize: 12, marginTop: 2, textAlign: 'center' },
    cardCount: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', marginTop: 2, textAlign: 'center' },
    modalOverlay: { flex: 1, justifyContent: 'flex-end' },
    modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
    modalSheet: {
        backgroundColor: '#0b1220',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        maxHeight: '85%',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    modalHandle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.25)',
        marginTop: 8,
        marginBottom: 4,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.1)',
    },
    modalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', flex: 1, paddingRight: 8 },
    modalBody: { paddingHorizontal: 16, paddingVertical: 12, paddingBottom: 28 },
    fieldBlock: { marginBottom: 14 },
    fieldLabel: { color: '#D1D5DB', fontSize: 13, fontWeight: '600', marginBottom: 6 },
    fieldSpaced: { marginTop: 8 },
    fieldHint: { color: '#6B7280', fontSize: 12, marginTop: 6, marginBottom: 4 },
    wordInput: {
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        padding: 12,
        color: '#FFFFFF',
        fontSize: 15,
    },
    textArea: { minHeight: 120, textAlignVertical: 'top' },
    inputDisabled: { opacity: 0.55 },
    saveBtn: {
        marginTop: 16,
        backgroundColor: '#FFFFFF',
        borderRadius: 999,
        paddingVertical: 14,
        alignItems: 'center',
    },
    saveBtnDisabled: { opacity: 0.45 },
    saveBtnText: { color: '#111827', fontSize: 15, fontWeight: '700' },
    loader: { marginVertical: 24 },
    emptyListText: { color: '#9CA3AF', textAlign: 'center', paddingVertical: 24 },
    personRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    personHandle: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
    accountChoiceList: { gap: 10, marginTop: 12 },
    accountChoice: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.04)',
    },
    accountChoiceOn: {
        borderColor: 'rgba(255,255,255,0.7)',
        backgroundColor: 'rgba(255,255,255,0.1)',
    },
    accountChoiceCopy: { flex: 1 },
    accountChoiceTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
    accountChoiceDetail: { color: '#9CA3AF', fontSize: 12, marginTop: 2 },
    accountTypeRow: { flexDirection: 'row', gap: 8 },
    accountTypeBtn: {
        flex: 1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        paddingVertical: 10,
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.04)',
    },
    accountTypeBtnActive: {
        borderColor: '#f472b6',
        backgroundColor: 'rgba(244,114,182,0.12)',
    },
    accountTypeBtnText: { color: '#D1D5DB', fontWeight: '600', fontSize: 12 },
    accountTypeBtnTextActive: { color: '#FBCFE8' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        paddingHorizontal: 10,
        paddingVertical: 6,
        backgroundColor: 'rgba(255,255,255,0.05)',
    },
    chipText: { color: '#E5E7EB', fontSize: 13 },
    placesModalSheet: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        maxHeight: '88%',
        overflow: 'hidden',
    },
    placesModalHandle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#555555',
        marginTop: 10,
        marginBottom: 8,
    },
    placesModalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 12,
    },
    placesModalTitle: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
        flex: 1,
        paddingRight: 8,
    },
    placesModalClose: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    placesModalBody: {
        paddingHorizontal: 16,
        paddingTop: 4,
    },
    placesSectionCard: {
        borderRadius: 16,
        padding: 16,
        marginBottom: 12,
        backgroundColor: 'rgba(255,255,255,0.04)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.06)',
    },
    placesSectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        marginBottom: 8,
    },
    placesSectionTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
        minWidth: 0,
    },
    placesSectionTitle: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
        flexShrink: 1,
    },
    placesCountBadge: {
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 4,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    placesCountBadgeText: {
        color: 'rgba(255,255,255,0.78)',
        fontSize: 12,
        fontWeight: '700',
    },
    placesSectionHint: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        lineHeight: 16,
        marginBottom: 12,
    },
    placesSearchInput: {
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        padding: 12,
        color: '#FFFFFF',
        fontSize: 15,
    },
    placesEditorInput: {
        marginTop: 10,
    },
    placesChipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 12,
    },
    placesChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        paddingHorizontal: 12,
        paddingVertical: 7,
        backgroundColor: 'rgba(255,255,255,0.05)',
    },
    placesChipText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    interestChip: {
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: '#f472b6',
    },
    interestChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
    selectTrigger: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: 'rgba(255,255,255,0.06)',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        paddingHorizontal: 12,
        paddingVertical: 12,
    },
    selectTriggerDisabled: { opacity: 0.45 },
    selectValue: { color: '#FFFFFF', fontSize: 15, flex: 1, paddingRight: 8 },
    selectPlaceholder: { color: '#6B7280', fontSize: 15, flex: 1, paddingRight: 8 },
    selectPanel: {
        marginTop: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(0,0,0,0.35)',
        maxHeight: 220,
        overflow: 'hidden',
    },
    selectFilter: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: '#FFFFFF',
    },
    selectList: { maxHeight: 180 },
    selectOption: { paddingHorizontal: 12, paddingVertical: 10 },
    selectOptionActive: { backgroundColor: 'rgba(244,114,182,0.15)' },
    selectOptionText: { color: '#E5E7EB', fontSize: 14 },
    flagGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    flagCell: {
        width: 44,
        height: 44,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.05)',
    },
    flagCellActive: {
        borderWidth: 2,
        borderColor: '#f472b6',
        backgroundColor: 'rgba(244,114,182,0.12)',
    },
    flagEmojiInput: { fontSize: 24, textAlign: 'center' },
});
