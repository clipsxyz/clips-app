import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
} from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { FEED_UI } from '../constants/feedUiTokens';
import CreatePencilCircleIcon from './CreatePencilCircleIcon.native';

type Props = BottomTabBarProps & {
  inboxBadgeCount: number;
  onCreatePress?: () => void;
};

function TabSquareIcon({ name, focused }: { name: string; focused: boolean }) {
  return (
    <View style={[styles.iconSquare, focused ? styles.iconSquareActive : styles.iconSquareInactive]}>
      <Icon name={name} size={FEED_UI.icon.tab} color={focused ? '#111827' : '#FFFFFF'} />
    </View>
  );
}

function CreateTabIcon() {
  // Create floats without the rounded-square tile — the dotted ring is the boundary.
  // Match neighbor icon-slot height so the Create label stays aligned.
  return (
    <View style={styles.createIconSlot}>
      <CreatePencilCircleIcon size={30} color="#FFFFFF" />
    </View>
  );
}

/**
 * Absolute floating tab icons over a NOW TV-style footer gradient.
 * No solid bar fill — media bleeds through the fade; FeedPageLayout paints a matching band.
 */
export default function MainTabBar({
  state,
  descriptors,
  navigation,
  inboxBadgeCount,
  onCreatePress,
}: Props) {
  const insets = useSafeAreaInsets();
  const tabRoutes = state?.routes || [];
  const activeRouteName = tabRoutes[state?.index ?? 0]?.name;
  const [showContributeCue, setShowContributeCue] = React.useState(false);

  React.useEffect(() => {
    if (activeRouteName !== 'Home') {
      setShowContributeCue(false);
      return;
    }
    setShowContributeCue(false);
    const appears = setTimeout(() => setShowContributeCue(true), 550);
    const hides = setTimeout(() => setShowContributeCue(false), 4300);
    return () => {
      clearTimeout(appears);
      clearTimeout(hides);
    };
  }, [activeRouteName]);

  const showAddYours = showContributeCue && activeRouteName === 'Home';
  const focusedTabRoute = tabRoutes[state?.index ?? 0];
  const focusedTabStyle = StyleSheet.flatten(
    focusedTabRoute ? descriptors[focusedTabRoute.key]?.options?.tabBarStyle : undefined,
  );
  const nestedRouteName = focusedTabRoute
    ? getFocusedRouteNameFromRoute(focusedTabRoute)
    : undefined;
  // Nested profile / post-detail screens: hide the floating footer (back-button pages).
  if (
    focusedTabStyle?.display === 'none' ||
    nestedRouteName === 'PostDetail' ||
    nestedRouteName === 'Profile' ||
    nestedRouteName === 'ViewProfile'
  ) {
    return null;
  }

  return (
    <View
      collapsable={false}
      style={[
        styles.wrap,
        { paddingBottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 10 : 6) },
      ]}
    >
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(11, 14, 20, 0.0)', 'rgba(11, 14, 20, 0.75)', 'rgba(11, 14, 20, 0.95)']}
        locations={[0, 0.45, 1]}
        style={styles.frostOverlay}
      />
      {tabRoutes.map((route, index) => {
        const options = descriptors[route.key]?.options || {};
        const focused = state.index === index;
        const label =
          typeof options.tabBarLabel === 'string'
            ? options.tabBarLabel
            : options.title ?? route.name;

        let iconName = 'ellipse-outline';
        if (route.name === 'Home') iconName = focused ? 'home' : 'home-outline';
        else if (route.name === 'Boost') iconName = focused ? 'flash' : 'flash-outline';
        else if (route.name === 'Create') iconName = focused ? 'add' : 'add-outline';
        else if (route.name === 'Search') iconName = focused ? 'search' : 'search-outline';
        else if (route.name === 'Inbox') iconName = focused ? 'chatbox-ellipses' : 'chatbox-ellipses-outline';

        const onPress = () => {
          if (route.name === 'Create') {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            // Never switch to the empty Create tab placeholder — open InstantCreate only.
            event.preventDefault();
            onCreatePress?.();
            return;
          }
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (event.defaultPrevented) return;

          if (route.name === 'Home') {
            if (!focused) {
              // Switching from another tab: return to Home without forcing a refetch.
              navigation.navigate('Home');
              return;
            }
            const onFeedRoot = !nestedRouteName || nestedRouteName === 'Feed';
            if (!onFeedRoot) {
              navigation.navigate('Home', { screen: 'Feed' });
              return;
            }
            // Already on the Newsfeed: trigger scroll-to-top + guarded refresh.
            navigation.navigate('Home', {
              screen: 'Feed',
              params: {
                homeRetapAt: Date.now(),
              },
            });
            return;
          }

          if (route.name === 'Inbox') {
            navigation.navigate('Inbox', {
              screen: 'InboxMain',
              params: {
                initialTab: 'messages',
                inboxTabTapAt: Date.now(),
              },
            });
            return;
          }

          if (!focused) {
            if (
              route.name === 'Home' ||
              route.name === 'Boost' ||
              route.name === 'Search'
            ) {
              navigation.navigate(route.name);
            }
          }
        };

        const onLongPress = () => {
          navigation.emit({
            type: 'tabLongPress',
            target: route.key,
          });
        };

        const showInboxBadge = route.name === 'Inbox' && inboxBadgeCount > 0;

        return (
          <TouchableOpacity
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={options.tabBarAccessibilityLabel}
            onPress={onPress}
            onLongPress={onLongPress}
            style={styles.tabItem}
            activeOpacity={0.85}
          >
            <View style={styles.iconStack}>
              {showAddYours && route.name === 'Create' ? (
                <View style={styles.addYoursBubble} pointerEvents="none">
                  <LinearGradient
                    colors={['#22C55E', '#FFD400', '#FF4D9A']}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.addYoursEdge}
                  >
                    <View style={styles.addYoursFill}>
                      <Icon name="location" size={10} color="#FFFFFF" />
                      <Text style={styles.addYoursText}>Add Yours</Text>
                    </View>
                  </LinearGradient>
                  <View style={styles.addYoursTail} />
                </View>
              ) : null}
              {route.name === 'Create' ? (
                <CreateTabIcon />
              ) : (
                <TabSquareIcon name={iconName} focused={focused} />
              )}
              {showInboxBadge ? <View style={styles.activityDot} accessibilityLabel="New inbox activity" /> : null}
            </View>
            <Text style={[styles.label, focused ? styles.labelActive : styles.labelInactive]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    paddingTop: 2,
    backgroundColor: 'transparent',
    borderTopWidth: 0,
    borderTopColor: 'transparent',
    overflow: 'visible',
    elevation: 0,
    zIndex: 20,
  },
  frostOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 0,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    overflow: 'visible',
    backgroundColor: 'transparent',
    zIndex: 1,
  },
  iconStack: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: FEED_UI.icon.tabSquare,
    paddingTop: 0,
    paddingRight: 8,
    overflow: 'visible',
  },
  iconSquare: {
    width: FEED_UI.icon.tabSquare,
    height: FEED_UI.icon.tabSquare,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSquareActive: {
    backgroundColor: '#F3F4F6',
  },
  iconSquareInactive: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  createIconSlot: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    marginTop: 2,
    fontSize: 10,
    fontWeight: '500',
  },
  labelActive: {
    color: '#FFFFFF',
  },
  labelInactive: {
    color: '#FFFFFF',
  },
  activityDot: {
    position: 'absolute',
    top: 0,
    right: 4,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#030712',
    zIndex: 6,
  },
  addYoursBubble: {
    position: 'absolute',
    bottom: 32,
    alignItems: 'center',
    zIndex: 20,
  },
  addYoursEdge: {
    borderRadius: 12,
    padding: 1.5,
  },
  addYoursFill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 10.5,
    backgroundColor: '#000000',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  addYoursText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  addYoursTail: {
    width: 6,
    height: 6,
    backgroundColor: '#000000',
    transform: [{ rotate: '45deg' }],
    marginTop: -3,
    borderRadius: 1,
  },
});
