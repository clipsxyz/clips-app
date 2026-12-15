export type MainTabName = 'Home' | 'Boost' | 'Create' | 'Search' | 'Inbox';

export const MAIN_TAB_NAMES: readonly MainTabName[] = ['Home', 'Boost', 'Create', 'Search', 'Inbox'];

export function isMainTabName(name: string | undefined): name is MainTabName {
    return !!name && (MAIN_TAB_NAMES as readonly string[]).includes(name);
}

/** Navigate to a primary tab from stack or nested tab screens. */
export function navigateMainTab(
    navigation: { navigate: (name: string, params?: object) => void },
    screen: MainTabName,
    params?: Record<string, unknown>,
) {
    navigation.navigate('MainTabs', { screen, params });
}

/** Open own Passport as a root stack screen (back button, no tab footer). */
export function navigatePassport(
    navigation: { navigate: (name: string, params?: object) => void },
    _fromTab: MainTabName = 'Home',
) {
    navigation.navigate('Passport');
}
