import { apiRequest } from './client';

export type LocationAlertCheck = {
    subscribed: boolean;
    notified_at?: string | null;
    location_key?: string;
    location_label?: string | null;
};

export async function checkLocationAlert(locationKey: string): Promise<LocationAlertCheck> {
    const key = String(locationKey || '').trim();
    if (!key) return { subscribed: false, notified_at: null };
    const q = encodeURIComponent(key);
    const data = await apiRequest(`/location-alerts/check?location_key=${q}`);
    return {
        subscribed: Boolean(data?.subscribed),
        notified_at: data?.notified_at ?? null,
        location_key: data?.location_key ?? key,
        location_label: data?.location_label ?? null,
    };
}

export async function toggleLocationAlert(opts: {
    locationKey: string;
    locationLabel?: string | null;
    city?: string | null;
    country?: string | null;
    enabled?: boolean;
}): Promise<LocationAlertCheck> {
    const location_key = String(opts.locationKey || '').trim();
    if (!location_key) {
        throw new Error('location_key required');
    }
    const body: Record<string, unknown> = { location_key };
    if (opts.locationLabel) body.location_label = opts.locationLabel;
    if (opts.city) body.city = opts.city;
    if (opts.country) body.country = opts.country;
    if (typeof opts.enabled === 'boolean') body.enabled = opts.enabled;

    const data = await apiRequest('/location-alerts', {
        method: 'POST',
        body: JSON.stringify(body),
    });
    return {
        subscribed: Boolean(data?.subscribed),
        notified_at: data?.notified_at ?? null,
        location_key: data?.location_key ?? location_key,
        location_label: data?.location_label ?? opts.locationLabel ?? null,
    };
}
