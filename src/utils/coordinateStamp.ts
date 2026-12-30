/** Compact static coordinate stamp lookup shared by Discover and Newsfeed header stamps. */
export const PLACE_COORDINATE_STAMPS: Record<string, string> = {
    // Countries
    ireland: '53.1424° N, 7.6921° W',
    'united kingdom': '55.3781° N, 3.4360° W',
    uk: '55.3781° N, 3.4360° W',
    'united states': '39.8283° N, 98.5795° W',
    usa: '39.8283° N, 98.5795° W',
    italy: '41.8719° N, 12.5674° E',
    france: '46.2276° N, 2.2137° E',
    spain: '40.4637° N, 3.7492° W',
    germany: '51.1657° N, 10.4515° E',
    portugal: '39.3999° N, 8.2245° W',
    netherlands: '52.1326° N, 5.2913° E',
    canada: '56.1304° N, 106.3468° W',
    australia: '25.2744° S, 133.7751° E',
    japan: '36.2048° N, 138.2529° E',
    brazil: '14.2350° S, 51.9253° W',
    mexico: '23.6345° N, 102.5528° W',
    india: '20.5937° N, 78.9629° E',
    'south korea': '35.9078° N, 127.7669° E',
    // Irish cities / counties
    dublin: '53.3498° N, 6.2603° W',
    cork: '51.8985° N, 8.4756° W',
    galway: '53.2707° N, 9.0568° W',
    limerick: '52.6638° N, 8.6267° W',
    belfast: '54.5973° N, 5.9301° W',
    waterford: '52.2593° N, 7.1101° W',
    kerry: '52.1545° N, 9.5669° W',
    donegal: '54.6538° N, 8.1096° W',
    kildare: '53.1589° N, 6.9096° W',
    wicklow: '52.9808° N, 6.0446° W',
    meath: '53.6055° N, 6.6564° W',
    finglas: '53.3894° N, 6.2981° W',
    // Global cities
    london: '51.5072° N, 0.1276° W',
    edinburgh: '55.9533° N, 3.1883° W',
    manchester: '53.4808° N, 2.2426° W',
    milan: '45.4642° N, 9.1900° E',
    rome: '41.9028° N, 12.4964° E',
    paris: '48.8566° N, 2.3522° E',
    'new york': '40.7128° N, 74.0060° W',
    'los angeles': '34.0522° N, 118.2437° W',
    tokyo: '35.6762° N, 139.6503° E',
    berlin: '52.5200° N, 13.4050° E',
    madrid: '40.4168° N, 3.7038° W',
    barcelona: '41.3874° N, 2.1686° E',
    amsterdam: '52.3676° N, 4.9041° E',
    lisbon: '38.7223° N, 9.1393° W',
    sydney: '33.8688° S, 151.2093° E',
    toronto: '43.6532° N, 79.3832° W',
    'sao paulo': '23.5505° S, 46.6333° W',
    'rio de janeiro': '22.9068° S, 43.1729° W',
};

export function lookupCoordinateStamp(
    ...names: Array<string | null | undefined>
): string | null {
    for (const raw of names) {
        const cleaned = String(raw || '')
            .trim()
            .toLowerCase()
            .replace(/^(county|co\.?)\s+/i, '')
            .split(',')[0]
            .trim();
        if (cleaned && PLACE_COORDINATE_STAMPS[cleaned]) {
            return PLACE_COORDINATE_STAMPS[cleaned];
        }
    }
    return null;
}

export function discoverStampReadout(
    key: 'nearby' | 'regional' | 'national' | 'following',
    place?: string | null,
    label?: string | null,
): string {
    if (key === 'nearby') return 'LOCAL • GPS';
    if (key === 'following') return 'YOUR NETWORK';
    return (
        lookupCoordinateStamp(place, label) ||
        (key === 'national' ? 'COUNTRY • FEED' : 'CITY • FEED')
    );
}

export function feedHeaderStampReadout({
    headerLabel,
    activeFeedKey,
    customLocation,
    customLocationLabel,
    showGazetteerTitle,
}: {
    headerLabel: string;
    activeFeedKey?: 'following' | 'nearby' | 'regional' | 'national' | null;
    customLocation?: string | null;
    customLocationLabel?: string | null;
    showGazetteerTitle?: boolean;
}): string {
    const normalized = String(headerLabel || '').trim().toLowerCase();
    if (showGazetteerTitle || normalized === 'gazetteer') {
        return 'GLOBAL FEED';
    }
    if (activeFeedKey === 'following' || normalized === 'following') {
        return 'YOUR NETWORK';
    }
    if (activeFeedKey === 'nearby' || normalized === 'nearby') {
        return 'LOCAL • GPS';
    }
    const coords = lookupCoordinateStamp(customLocationLabel, customLocation, headerLabel);
    if (coords) return coords;
    if (activeFeedKey === 'national') return 'COUNTRY • FEED';
    if (activeFeedKey === 'regional') return 'CITY • FEED';
    return 'LOCATION • FEED';
}
