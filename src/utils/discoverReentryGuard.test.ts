import { describe, expect, it } from 'vitest';

import { navigationStateHasFlowRoute } from './discoverReentryGuard';

describe('navigationStateHasFlowRoute', () => {
    it('detects InstantCreate on the root stack even when Feed is nested under MainTabs', () => {
        expect(
            navigationStateHasFlowRoute({
                index: 1,
                routes: [
                    {
                        name: 'MainTabs',
                        state: {
                            index: 0,
                            routes: [
                                {
                                    name: 'Home',
                                    state: {
                                        index: 0,
                                        routes: [{ name: 'Feed' }],
                                    },
                                },
                            ],
                        },
                    },
                    { name: 'InstantCreate' },
                ],
            }),
        ).toBe(true);
    });

    it('detects Stories above MainTabs', () => {
        expect(
            navigationStateHasFlowRoute({
                index: 1,
                routes: [{ name: 'MainTabs' }, { name: 'Stories' }],
            }),
        ).toBe(true);
    });

    it('returns false for MainTabs / Feed only', () => {
        expect(
            navigationStateHasFlowRoute({
                index: 0,
                routes: [
                    {
                        name: 'MainTabs',
                        state: {
                            index: 0,
                            routes: [{ name: 'Home', state: { routes: [{ name: 'Feed' }] } }],
                        },
                    },
                ],
            }),
        ).toBe(false);
    });
});
