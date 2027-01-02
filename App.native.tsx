/**
 * Clips App - React Native
 * Social media app with live streaming
 */

import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, LogBox, NativeModules, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, View, DeviceEventEmitter } from 'react-native';

// Belt-and-suspenders with index.js — never let yellow LogBox banners cover splash/feed.
LogBox.ignoreAllLogs(true);
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { CommonActions, DarkTheme, NavigationContainer, StackActions, getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { isMainTabName } from './src/navigation/mainTabs';
import { resetRootToScreen, rootNavigationRef as navigationRef } from './src/navigation/rootNavigationRef';
import { handleIncomingDeepLink, linking, wasDeepLinkProcessed } from './src/navigation/linking';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { enableFreeze } from 'react-native-screens';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/Auth';
import {
  countUnseenStoryInsights,
  inboxBadgeFromEventPayload,
  inboxBadgeTotal,
  loadInboxUnreadParts,
} from './src/utils/inboxUnread';
import {
  HomeTabStack,
  BoostTabStack,
  SearchTabStack,
  InboxTabStack,
} from './src/navigation/mainTabStacks.native';
import MainTabBar from './src/components/MainTabBar.native';

// Import screens
import BoostScreen from './src/screens/BoostScreen';
import ProfileCoverScreen from './src/screens/ProfileCoverScreen';
import LiveStreamScreen from './src/screens/LiveStreamScreen';
import DiscoverScreen from './src/screens/DiscoverScreen';
import LoginScreen from './src/screens/LoginScreen';
import PostDetailScreen from './src/screens/PostDetailScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import StoriesScreen from './src/screens/StoriesScreen';
import ViewProfileScreen from './src/screens/ViewProfileScreen';
import CreateScreen from './src/screens/CreateScreen';
import InstantCreateScreen from './src/screens/InstantCreateScreen';
import ReportPostSheetHost from './src/components/ReportPostSheet.native';
import PlaceSheetHost from './src/components/PlaceSheetHost.native';
import { GAZETTEER_ABYSS } from './src/theme/gazetteerAmbientNative';
import {
  DISCOVER_REENTRY_FLOW_ROUTES,
  externalHandoffActive,
  navigationStateHasFlowRoute,
} from './src/utils/discoverReentryGuard';
import GalleryPreviewScreen from './src/screens/GalleryPreviewScreen';
import InstantFiltersScreen from './src/screens/InstantFiltersScreen';
import TextOnlyCreateScreen from './src/screens/TextOnlyCreateScreen';
import StoryLinkCreateScreen from './src/screens/StoryLinkCreateScreen';
import TextOnlyPostDetailsScreen from './src/screens/TextOnlyPostDetailsScreen';
import MessagesScreen from './src/screens/MessagesScreen';
import CollectionFeedScreen from './src/screens/CollectionFeedScreen';
import ContentPreferencesScreen from './src/screens/ContentPreferencesScreen';
import VideoPlaybackSettingsScreen from './src/screens/VideoPlaybackSettingsScreen';
import ScheduledPostsScreen from './src/screens/ScheduledPostsScreen';
import ProfileViewsScreen from './src/screens/ProfileViewsScreen';
import AvatarCreatorScreen from './src/screens/AvatarCreatorScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import ChangePhoneNumberScreen from './src/screens/ChangePhoneNumberScreen';
import PaymentScreen from './src/screens/PaymentScreen';
import PaymentSuccessScreen from './src/screens/PaymentSuccessScreen';
import BoostSuccessScreen from './src/screens/BoostSuccessScreen';
import BoostAnalyticsScreen from './src/screens/BoostAnalyticsScreen';
import BoostCancelScreen from './src/screens/BoostCancelScreen';
import SplashScreen from './src/screens/SplashScreen';
import LandingScreen from './src/screens/LandingScreen';
import TermsScreen from './src/screens/TermsScreen';
import PublicPostScreen from './src/screens/PublicPostScreen';
import PublicStoryScreen from './src/screens/PublicStoryScreen';
import ClipScreen from './src/screens/ClipScreen';
import Story24ComposerScreen from './src/screens/Story24ComposerScreen';
import ScenesScreen from './src/screens/ScenesScreen';
import ImageFullscreenScreen from './src/screens/ImageFullscreenScreen.native';
import { initializeNotifications, teardownNotifications } from './src/services/notifications';
import { startStoreBilling } from './src/services/storeBilling';
import { hydrateAuthTokenFromStorage } from './src/utils/authTokenBridge';
import { resetGlobalVideoMutedForNewSession } from './src/utils/globalVideoMuteNative';
import ForegroundPushBanner from './src/components/ForegroundPushBanner.native';
import NotificationPermissionModal from './src/components/NotificationPermissionModal.native';
import BoostActivatedModal from './src/components/BoostActivatedModal.native';
import GazetteerAlertHost from './src/components/GazetteerAlertHost.native';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

// Freeze inactive screens so background tabs stop re-rendering on the JS thread.
// Without this, every context/poll update reconciled all mounted tab trees. Called once
// at module load, before the first navigator renders.
enableFreeze(true);

type ErrorBoundaryState = { error: Error | null };

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('App render error:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, backgroundColor: '#0b0711', padding: 20, paddingTop: 48 }}>
          <Text style={{ color: '#f87171', fontSize: 18, fontWeight: '700', marginBottom: 12 }}>
            App failed to load
          </Text>
          <ScrollView>
            <Text style={{ color: '#e5e7eb', fontSize: 13, fontFamily: 'monospace' }}>
              {this.state.error.message}
              {'\n\n'}
              {this.state.error.stack}
            </Text>
          </ScrollView>
        </View>
      );
    }
    return this.props.children;
  }
}

// MainTabBar is a floating glass bar; the navigator must not paint its own opaque
// panel or hairline underneath it, otherwise it clips the ambient tint again.
const TAB_BAR_STYLE = {
  backgroundColor: 'transparent',
  borderTopWidth: 0,
  borderTopColor: 'transparent',
  elevation: 0,
  shadowOpacity: 0,
  shadowColor: 'transparent',
  position: 'absolute' as const,
  left: 0,
  right: 0,
  bottom: 0,
};

function inboxStackIndex(state: { routes?: Array<{ name: string; state?: { index?: number } }> } | undefined): number {
  const inbox = (state?.routes || []).find((route) => route.name === 'Inbox');
  const nested = inbox?.state;
  if (!nested || typeof nested.index !== 'number') return 0;
  return nested.index;
}

/** Drop PostDetail / ViewProfile from Inbox without refocusing the Inbox tab. */
function popInboxStackToList(navigation: { getState?: () => any; dispatch: (action: any) => void }) {
  const current = navigation.getState?.();
  if (!current || inboxStackIndex(current) === 0) return;

  navigation.dispatch((state: any) => {
    const tabRoutes = Array.isArray(state?.routes) ? state.routes : [];
    const rawFocused = tabRoutes[state?.index]?.name;
    const focusedName = isMainTabName(rawFocused) ? rawFocused : 'Home';
    const inboxRoute = tabRoutes.find((route: { name: string }) => route.name === 'Inbox');
    const nested = inboxRoute?.state;
    const nestedKey = typeof nested?.key === 'string' ? nested.key : '';
    const nestedIndex = typeof nested?.index === 'number' ? nested.index : 0;

    // Dispatch helpers MUST return an action (`NAVIGATE` / `POP_TO_TOP`).
    // Returning the tab navigator `state` (`type: 'tab'`) triggers
    // "The action 'tab' was not handled by any navigator."
    if (!nestedKey || nestedIndex === 0) {
      return CommonActions.navigate({ name: focusedName });
    }

    return {
      ...StackActions.popToTop(),
      target: nestedKey,
    };
  });
}

/** Keep nav chrome transparent so FeedAmbientCanvas shows through frosted bars. */
const NAV_THEME = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: 'transparent',
    card: 'transparent',
    border: 'transparent',
  },
};

function CreateTabPlaceholder() {
  return <View style={styles.createTabPlaceholder} />;
}

function MainTabs() {
  const { user, ready } = useAuth();
  const [inboxBadgeCount, setInboxBadgeCount] = useState(0);

  useEffect(() => {
    if (!ready || user) return;
    resetRootToScreen('Landing');
  }, [ready, user]);

  useEffect(() => {
    if (!user?.handle) {
      setInboxBadgeCount(0);
      return;
    }
    let mounted = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let consecutiveFailures = 0;
    const handle = user.handle;
    const refresh = async () => {
      let failed = 0;
      try {
        const [parts, insights] = await Promise.all([
          loadInboxUnreadParts(handle),
          countUnseenStoryInsights(handle),
        ]);
        if (mounted) setInboxBadgeCount(inboxBadgeTotal({ ...parts, insights }));
      } catch {
        failed = 1;
      }
      consecutiveFailures = failed === 0 ? 0 : consecutiveFailures + 1;
      if (mounted && consecutiveFailures === 1) {
        console.warn('[inbox] badge endpoint unreachable; backing off to 30s polls');
      }
      if (mounted) {
        timer = setTimeout(() => void refresh(), consecutiveFailures > 0 ? 30000 : 8000);
      }
    };
    void refresh();

    const onInboxUnread = (payload?: {
      handle?: string;
      unread?: number;
      messages?: number;
      groups?: number;
      notifications?: number;
      insights?: number;
    }) => {
      if (payload?.handle && payload.handle !== handle) return;
      const immediate = inboxBadgeFromEventPayload(payload);
      if (immediate != null) {
        setInboxBadgeCount(immediate);
        return;
      }
      void refresh();
    };
    const onNotificationsChanged = (payload?: { handle?: string }) => {
      if (payload?.handle && payload.handle !== handle) return;
      void refresh();
    };

    const subs = [
      DeviceEventEmitter.addListener('inboxUnreadChanged', onInboxUnread),
      DeviceEventEmitter.addListener('notificationsUpdated', onNotificationsChanged),
      DeviceEventEmitter.addListener('notificationCreated', onNotificationsChanged),
      DeviceEventEmitter.addListener('conversationUpdated', () => {
        void refresh();
      }),
    ];
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });

    return () => {
      mounted = false;
      if (timer) clearTimeout(timer);
      subs.forEach((s) => s.remove());
      appStateSub.remove();
    };
  }, [user?.handle]);

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: TAB_BAR_STYLE,
        sceneStyle: { backgroundColor: 'transparent' },
        lazy: true,
        freezeOnBlur: true,
      }}
      tabBar={(props) => (
        <MainTabBar
          {...props}
          inboxBadgeCount={inboxBadgeCount}
          onCreatePress={() => {
            if (navigationRef.isReady()) {
              navigationRef.navigate('InstantCreate' as never);
            }
          }}
        />
      )}
    >
      <Tab.Screen
        name="Home"
        component={HomeTabStack}
        options={{
          title: 'Home',
          // freezeOnBlur detaches Android TextureViews → black MP4 after Boost → Home.
          freezeOnBlur: false,
        }}
      />
      <Tab.Screen
        name="Boost"
        component={BoostTabStack}
        options={{ title: 'Boost', tabBarStyle: { display: 'none' } }}
      />
      <Tab.Screen
        name="Create"
        component={CreateTabPlaceholder}
        options={{ title: 'Create' }}
      />
      <Tab.Screen name="Search" component={SearchTabStack} options={{ title: 'Search' }} />
      <Tab.Screen
        name="Inbox"
        component={InboxTabStack}
        options={({ route }) => ({
          title: 'Inbox',
          tabBarStyle:
            getFocusedRouteNameFromRoute(route) === 'PostDetail'
              ? { display: 'none' }
              : TAB_BAR_STYLE,
        })}
        listeners={({ navigation }) => ({
          blur: () => {
            popInboxStackToList(navigation);
          },
          tabPress: (e) => {
            const nestedIndex = inboxStackIndex(navigation.getState());
            if (nestedIndex > 0) {
              e.preventDefault();
              navigation.navigate('Inbox', {
                screen: 'InboxMain',
                params: { initialTab: 'messages', inboxTabTapAt: Date.now() },
              });
            }
          },
        })}
      />
    </Tab.Navigator>
  );
}

const DISCOVER_REENTRY_HOLD = new Set([
  'Discover',
  'Splash',
  'Landing',
  'Login',
  'Payment',
  'PaymentSuccess',
]);

async function userChoseToLeaveApp(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const consume = NativeModules.UserLeaveHint?.consume as undefined | (() => Promise<boolean>);
  if (typeof consume !== 'function') return true;
  try {
    return !!(await consume());
  } catch {
    return true;
  }
}

/**
 * Signed-in users land on Discover after they really leave the app.
 * System sheets (gallery, camera, screen recording) and create/composer
 * screens stay where they are.
 */
function DiscoverReentry() {
  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    let backgrounded = false;
    let leftAt = 0;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgrounded = true;
        leftAt = Date.now();
        return;
      }
      if (state !== 'active' || !backgrounded) return;
      backgrounded = false;
      const awayFor = Date.now() - leftAt;
      void (async () => {
        const userLeft = await userChoseToLeaveApp();
        if (!userRef.current || !navigationRef.isReady()) return;
        if (externalHandoffActive()) return;
        // Until the native leave hint is in the installed app, ignore a brief
        // system sheet (screen recorder, permission) that only flashes the activity.
        const moduleReady = typeof NativeModules.UserLeaveHint?.consume === 'function';
        if (!moduleReady && awayFor < 2500) return;
        // Prefer the full stack: fullScreenModal Create/Shorts can leave
        // getCurrentRoute() stuck on Feed underneath, which used to yank users
        // back to Discover mid-open.
        const rootState = navigationRef.getRootState?.() ?? navigationRef.getState?.();
        if (navigationStateHasFlowRoute(rootState as never)) return;
        const name = navigationRef.getCurrentRoute()?.name;
        if (!name || DISCOVER_REENTRY_HOLD.has(name) || DISCOVER_REENTRY_FLOW_ROUTES.has(name)) return;
        if (!userLeft) return;
        navigationRef.navigate('Discover' as never);
      })();
    });
    return () => sub.remove();
  }, []);

  return null;
}

function App(): React.JSX.Element {
  const lastProcessedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (!url || url === lastProcessedUrlRef.current || wasDeepLinkProcessed(url)) return;
      lastProcessedUrlRef.current = url;
      if (url.includes('boost/success')) {
        handleIncomingDeepLink(url);
      }
    });
    return () => subscription.remove();
  }, []);

  React.useEffect(() => {
    if (typeof resetGlobalVideoMutedForNewSession === 'function') {
      resetGlobalVideoMutedForNewSession();
    }
    void hydrateAuthTokenFromStorage();
  }, []);

  React.useEffect(() => {
    let dispose = () => {};
    let cancelled = false;
    void startStoreBilling()
      .then((stop) => {
        if (cancelled) stop();
        else dispose = stop;
      })
      .catch((error) => {
        console.warn('Store billing did not start:', error);
      });
    return () => {
      cancelled = true;
      dispose();
    };
  }, []);

  React.useEffect(() => {
    initializeNotifications()
      .then(() =>
        import('./src/services/notifications').then((mod) => {
          const register =
            'registerFcmTokenForCurrentUser' in mod
              ? (mod as { registerFcmTokenForCurrentUser?: () => Promise<string | null> })
                  .registerFcmTokenForCurrentUser
              : undefined;
          return register?.();
        }),
      )
      .catch((error) => {
        console.warn('Native notification initialization failed:', error);
      });
    return () => teardownNotifications();
  }, []);

  return (
    <AppErrorBoundary>
    <GestureHandlerRootView style={styles.appRoot}>
    <AuthProvider>
      <BottomSheetModalProvider>
      <SafeAreaProvider>
        <DiscoverReentry />
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
        <ForegroundPushBanner />
        <NotificationPermissionModal />
        <BoostActivatedModal />
        <GazetteerAlertHost />
        <ReportPostSheetHost />
        <PlaceSheetHost />
        <View style={styles.appRoot}>
        <NavigationContainer
          ref={navigationRef}
          theme={NAV_THEME}
          linking={linking}
        >
          <Stack.Navigator
            initialRouteName="Splash"
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: GAZETTEER_ABYSS },
            }}
          >
          <Stack.Screen
            name="Splash"
            component={SplashScreen}
            options={{ contentStyle: { backgroundColor: '#000000' } }}
          />
          {/* Transparent so FeedAmbientCanvas can bleed under the frosted tab bar. */}
          <Stack.Screen
            name="MainTabs"
            component={MainTabs}
            options={{ contentStyle: { backgroundColor: 'transparent' } }}
          />
          {/* Full-screen media viewer — real native route (was an RN <Modal>). */}
          <Stack.Screen
            name="ImageFullscreenModal"
            component={ImageFullscreenScreen}
            options={{
              presentation: 'transparentModal',
              animation: 'fade',
              headerShown: false,
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen name="Discover" component={DiscoverScreen} />
          {/* Own passport — root route so back returns to Discover and no tab footer shows. */}
          <Stack.Screen name="Passport" component={ProfileScreen} />
          <Stack.Screen name="ProfileCover" component={ProfileCoverScreen} />
          <Stack.Screen
            name="Boost"
            component={BoostScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="Live"
            component={LiveStreamScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="Login"
            component={LoginScreen}
            options={{ contentStyle: { backgroundColor: '#000000' } }}
          />
          <Stack.Screen name="PostDetail" component={PostDetailScreen} />
          <Stack.Screen
            name="Stories"
            component={StoriesScreen}
            options={({ route }) => {
              const fromStories24 = Boolean(
                (route.params as { fromStories24Rail?: boolean } | undefined)?.fromStories24Rail,
              );
              // Stories 24 uses the same card push/pop as passport PostDetail.
              // Disable interactive dismiss so the opening tap/swipe cannot pop
              // the viewer straight back to the feed.
              if (fromStories24) {
                return {
                  contentStyle: { backgroundColor: '#000000' },
                  animation: 'default' as const,
                  gestureEnabled: false,
                };
              }
              return {
                presentation: 'fullScreenModal' as const,
                contentStyle: { backgroundColor: '#000000' },
                animation: 'default' as const,
                gestureEnabled: false,
              };
            }}
          />
          <Stack.Screen
            name="StoryViewer"
            component={StoriesScreen}
            options={{
              presentation: 'fullScreenModal',
              contentStyle: { backgroundColor: '#000000' },
              animation: 'default',
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="Scenes"
            component={ScenesScreen as React.ComponentType}
            options={{
              presentation: 'fullScreenModal',
              animation: 'fade_from_bottom',
              animationDuration: 200,
              contentStyle: { backgroundColor: '#000000' },
              gestureEnabled: false,
            }}
          />
          <Stack.Screen name="ViewProfile" component={ViewProfileScreen} />
          <Stack.Screen
            name="CreateComposer"
            component={CreateScreen}
            options={{ presentation: 'modal', gestureEnabled: false }}
          />
          <Stack.Screen
            name="InstantCreate"
            component={InstantCreateScreen}
            options={{
              presentation: 'fullScreenModal',
              // Opening Create from the tab bar used to inherit the press as a
              // dismiss swipe and snap straight back to Home.
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="CreatePost"
            component={InstantCreateScreen}
            options={{
              presentation: 'fullScreenModal',
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="GalleryPreview"
            component={GalleryPreviewScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="InstantFilters"
            component={InstantFiltersScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="TextOnlyCreate"
            component={TextOnlyCreateScreen}
            options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
          />
          <Stack.Screen
            name="StoryLinkCreate"
            component={StoryLinkCreateScreen}
            options={{ presentation: 'fullScreenModal', gestureEnabled: false }}
          />
          <Stack.Screen
            name="TextOnlyPostDetails"
            component={TextOnlyPostDetailsScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen name="Messages" component={MessagesScreen} />
          <Stack.Screen name="CollectionFeed" component={CollectionFeedScreen} />
          <Stack.Screen
            name="ContentPreferences"
            component={ContentPreferencesScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="VideoPlaybackSettings"
            component={VideoPlaybackSettingsScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="ScheduledPosts"
            component={ScheduledPostsScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="ProfileViews"
            component={ProfileViewsScreen}
            options={{ presentation: 'card' }}
          />
          <Stack.Screen
            name="AvatarCreator"
            component={AvatarCreatorScreen}
            options={{
              presentation: 'fullScreenModal',
              animation: 'fade_from_bottom',
              contentStyle: { backgroundColor: '#0b0711' },
            }}
          />
          <Stack.Screen
            name="Settings"
            component={SettingsScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="ChangePhoneNumber"
            component={ChangePhoneNumberScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="Payment"
            component={PaymentScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="PaymentSuccess"
            component={PaymentSuccessScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="BoostSuccess"
            component={BoostSuccessScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen
            name="BoostCancel"
            component={BoostCancelScreen}
            options={{ presentation: 'modal' }}
          />
          <Stack.Screen name="BoostAnalytics" component={BoostAnalyticsScreen} />
          <Stack.Screen
            name="Landing"
            component={LandingScreen}
            options={{ contentStyle: { backgroundColor: '#000000' } }}
          />
          <Stack.Screen name="Terms" component={TermsScreen} />
          <Stack.Screen name="PublicPost" component={PublicPostScreen} />
          <Stack.Screen
            name="PublicStory"
            component={PublicStoryScreen}
            options={{
              presentation: 'fullScreenModal',
              contentStyle: { backgroundColor: '#000000' },
            }}
          />
          <Stack.Screen
            name="Clip"
            component={ClipScreen}
            options={{ presentation: 'fullScreenModal' }}
          />
          <Stack.Screen
            name="Story24Composer"
            component={Story24ComposerScreen}
            options={{ presentation: 'fullScreenModal' }}
          />
          </Stack.Navigator>
        </NavigationContainer>
        </View>
      </SafeAreaProvider>
      </BottomSheetModalProvider>
    </AuthProvider>
    </GestureHandlerRootView>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    // Match share-card Passport abyss / FeedAmbientCanvas.
    backgroundColor: '#000000',
  },
  createTabPlaceholder: {
    flex: 1,
    backgroundColor: GAZETTEER_ABYSS,
  },
});

export default App;
