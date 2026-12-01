import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Linking,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { linkAttachmentHostLabel, normalizeHttpUrl } from '../utils/linkPreview';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    visible: boolean;
    url?: string | null;
    onClose: () => void;
};

type NavState = {
    url?: string;
    loading?: boolean;
    title?: string;
};

type WebViewComponent = React.ComponentType<{
    source: { uri: string };
    style?: object;
    onLoadStart?: () => void;
    onLoadEnd?: () => void;
    onError?: () => void;
    onHttpError?: (event: { nativeEvent?: { statusCode?: number } }) => void;
    onNavigationStateChange?: (navState: NavState) => void;
    startInLoadingState?: boolean;
    allowsBackForwardNavigationGestures?: boolean;
    setSupportMultipleWindows?: boolean;
    originWhitelist?: string[];
}>;

function loadWebView(): WebViewComponent | null {
    try {
        // Lazy require so FeedTextOnlyCard can render even if the native
        // WebView module is not linked in the current binary yet.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const mod = require('react-native-webview') as { WebView?: WebViewComponent; default?: WebViewComponent };
        return mod.WebView || mod.default || null;
    } catch (error) {
        console.warn('[InAppLinkBrowser] WebView unavailable:', error);
        return null;
    }
}

/**
 * Instagram-style in-app browser: persistent Gazetteer header + live host,
 * WebView body, close control, and Open in external browser fallback.
 */
export default function InAppLinkBrowserSheet({ visible, url, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const safeUrl = useMemo(() => normalizeHttpUrl(url), [url]);
    const [currentUrl, setCurrentUrl] = useState<string | null>(safeUrl);
    const domain = linkAttachmentHostLabel(currentUrl || safeUrl);
    const [menuOpen, setMenuOpen] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [WebView, setWebView] = useState<WebViewComponent | null>(null);

    useEffect(() => {
        if (!visible) {
            setMenuOpen(false);
            setLoading(true);
            setLoadFailed(false);
            setCurrentUrl(safeUrl);
            return;
        }
        setMenuOpen(false);
        setLoading(true);
        setLoadFailed(false);
        setCurrentUrl(safeUrl);
        const Component = loadWebView();
        setWebView(() => Component);
        if (!Component) {
            setLoading(false);
            setLoadFailed(true);
        }
    }, [visible, safeUrl]);

    const openExternally = useCallback(async () => {
        const target = normalizeHttpUrl(currentUrl) || safeUrl;
        if (!target) return;
        setMenuOpen(false);
        try {
            await Linking.openURL(target);
        } catch (error) {
            console.error('Failed to open link in browser:', error);
        }
    }, [currentUrl, safeUrl]);

    const handleClose = useCallback(() => {
        setMenuOpen(false);
        onClose();
    }, [onClose]);

    const handleNavigationStateChange = useCallback((navState: NavState) => {
        const next = normalizeHttpUrl(navState?.url);
        if (next) {
            setCurrentUrl(next);
        }
        if (typeof navState?.loading === 'boolean') {
            setLoading(navState.loading);
        }
    }, []);

    return (
        <Modal
            visible={visible && Boolean(safeUrl)}
            animationType="slide"
            presentationStyle="fullScreen"
            onRequestClose={handleClose}
        >
            <View style={[styles.root, { paddingTop: Math.max(insets.top, 8) }]}>
                <View style={styles.header} pointerEvents="box-none">
                    <Pressable
                        onPress={handleClose}
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel="Close"
                        style={styles.headerSideBtn}
                    >
                        <Icon name="close" size={ox(24)} color="#111827" />
                    </Pressable>

                    <View style={styles.headerCenter} pointerEvents="none">
                        <Text style={styles.brand} numberOfLines={1}>
                            Gazetteer
                        </Text>
                        <Text style={styles.domain} numberOfLines={1} ellipsizeMode="tail">
                            {domain}
                        </Text>
                    </View>

                    <View style={styles.headerRight} pointerEvents="box-none">
                        <Pressable
                            onPress={() => setMenuOpen((open) => !open)}
                            hitSlop={12}
                            accessibilityRole="button"
                            accessibilityLabel="Link options"
                            style={styles.headerSideBtn}
                        >
                            <Icon name="ellipsis-horizontal" size={ox(22)} color="#111827" />
                        </Pressable>
                        {menuOpen ? (
                            <View style={styles.menu}>
                                <Pressable
                                    onPress={() => void openExternally()}
                                    style={styles.menuItem}
                                    accessibilityRole="button"
                                    accessibilityLabel="Open in external browser"
                                >
                                    <Icon name="open-outline" size={ox(16)} color="#111827" />
                                    <Text style={styles.menuItemText}>Open in external browser</Text>
                                </Pressable>
                            </View>
                        ) : null}
                    </View>
                </View>

                <View style={styles.body}>
                    {safeUrl && !loadFailed && WebView ? (
                        <WebView
                            source={{ uri: safeUrl }}
                            style={styles.webview}
                            onLoadStart={() => {
                                setLoading(true);
                                setLoadFailed(false);
                            }}
                            onLoadEnd={() => setLoading(false)}
                            onNavigationStateChange={handleNavigationStateChange}
                            onError={() => {
                                setLoading(false);
                                setLoadFailed(true);
                            }}
                            onHttpError={(event) => {
                                const status = Number(event?.nativeEvent?.statusCode || 0);
                                if (status >= 500 || status === 404) {
                                    setLoading(false);
                                    setLoadFailed(true);
                                }
                            }}
                            startInLoadingState
                            allowsBackForwardNavigationGestures
                            setSupportMultipleWindows={false}
                            originWhitelist={['http://*', 'https://*']}
                        />
                    ) : (
                        <View style={styles.fallback}>
                            <Icon name="warning-outline" size={ox(36)} color="#6B7280" />
                            <Text style={styles.fallbackTitle}>Couldn’t load this page</Text>
                            <Text style={styles.fallbackCopy} numberOfLines={2}>
                                {domain || 'This link'} couldn’t be opened inside Gazetteer.
                            </Text>
                            <Pressable
                                onPress={() => void openExternally()}
                                style={styles.fallbackBtn}
                                accessibilityRole="button"
                                accessibilityLabel="Open in external browser"
                            >
                                <Text style={styles.fallbackBtnText}>Open in external browser</Text>
                            </Pressable>
                        </View>
                    )}

                    {loading && !loadFailed ? (
                        <View style={styles.loadingOverlay} pointerEvents="none">
                            <ActivityIndicator size="small" color="#111827" />
                        </View>
                    ) : null}

                    {menuOpen ? (
                        <Pressable
                            style={styles.menuDismiss}
                            onPress={() => setMenuOpen(false)}
                            accessibilityLabel="Dismiss menu"
                        />
                    ) : null}
                </View>

                <View style={{ height: Math.max(insets.bottom, 8), backgroundColor: '#FFFFFF' }} />
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: ox(8),
        paddingBottom: ox(10),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(17,24,39,0.12)',
        backgroundColor: '#FFFFFF',
        zIndex: 30,
        elevation: 8,
        overflow: 'visible',
    },
    headerSideBtn: {
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 31,
    },
    headerCenter: {
        flex: 1,
        alignItems: 'center',
        paddingHorizontal: ox(8),
        minWidth: 0,
    },
    brand: {
        color: '#111827',
        fontSize: ox(15),
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    domain: {
        marginTop: 1,
        color: '#6B7280',
        fontSize: ox(12),
        fontWeight: '500',
        maxWidth: '100%',
    },
    headerRight: {
        position: 'relative',
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
        zIndex: 32,
    },
    menu: {
        position: 'absolute',
        top: ox(44),
        right: 0,
        minWidth: ox(210),
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(17,24,39,0.12)',
        shadowColor: '#000',
        shadowOpacity: 0.14,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 10,
        overflow: 'hidden',
        zIndex: 40,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        paddingHorizontal: ox(14),
        paddingVertical: ox(12),
    },
    menuItemText: {
        color: '#111827',
        fontSize: ox(14),
        fontWeight: '600',
    },
    body: {
        flex: 1,
        backgroundColor: '#F8FAFC',
        position: 'relative',
        zIndex: 1,
    },
    webview: {
        flex: 1,
        backgroundColor: '#FFFFFF',
    },
    loadingOverlay: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(248,250,252,0.55)',
    },
    menuDismiss: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 5,
    },
    fallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(28),
        gap: ox(10),
    },
    fallbackTitle: {
        color: '#111827',
        fontSize: ox(17),
        fontWeight: '700',
        textAlign: 'center',
    },
    fallbackCopy: {
        color: '#6B7280',
        fontSize: ox(14),
        lineHeight: ox(20),
        textAlign: 'center',
        marginBottom: ox(6),
    },
    fallbackBtn: {
        marginTop: ox(4),
        paddingHorizontal: ox(18),
        paddingVertical: ox(11),
        borderRadius: ox(999),
        backgroundColor: '#111827',
    },
    fallbackBtnText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
    },
});
