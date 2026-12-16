import type { LocationSuggestion } from '../api/locations';
import { geoFieldsFromSuggestion } from '../api/locations';
import {
    feedHeaderLabelFromSuggestion,
    parsedPlaceFeedFromSuggestion,
} from './placeFeedLevels';
import { primaryPlaceTag, resolvePlaceFeedSelection } from './pickPlaceFeedScope';

export type ComposerPlaceFields = {
    /** City / area line posted as `location` / `location_label`. */
    location: string;
    venue: string;
    landmark: string;
    placeId?: string;
    latitude?: number;
    longitude?: number;
    /** Same parent city Discover uses for venue fallbacks. */
    city: string | null;
    regional: string | null;
    national: string | null;
};

function clean(value: string | undefined | null): string {
    return String(value || '').trim();
}

/**
 * Map a Places suggestion to Create/Post location+venue+landmark fields using the
 * same parsing Discover uses for feed filters (`resolvePlaceFeedSelection`).
 *
 * Prefer full Google `display_name` / `name` primary text — not the truncated
 * feed-header label (which shortens long venues like Madison Square Garden).
 */
export function composerPlaceFieldsFromSuggestion(s: LocationSuggestion): ComposerPlaceFields {
    const parsed = parsedPlaceFeedFromSuggestion(s);
    const selection = resolvePlaceFeedSelection(s);
    const geo = geoFieldsFromSuggestion(s);
    const mainText =
        clean(s.display_name) ||
        clean(s.name).split(',')[0] ||
        feedHeaderLabelFromSuggestion(s, parsed);
    const secondaryParts = clean(s.name)
        .split(',')
        .slice(1)
        .map((p) => p.trim())
        .filter(Boolean);
    const primary =
        primaryPlaceTag(mainText) ||
        primaryPlaceTag(parsed.fullName) ||
        primaryPlaceTag(clean(s.name)) ||
        mainText;

    const city =
        clean(s.city) ||
        clean(s.regional) ||
        clean(parsed.regional) ||
        clean(selection.parentFilter) ||
        clean(secondaryParts[0]) ||
        null;
    const regional = clean(parsed.regional) || city;
    const national =
        clean(parsed.national) ||
        clean(s.country) ||
        clean(s.national) ||
        clean(secondaryParts[secondaryParts.length - 1]) ||
        null;

    const isVenue = s.type === 'venue' || selection.filterType === 'venue';
    const isLandmark = s.type === 'landmark' || selection.filterType === 'landmark';
    // Stadiums / gardens often arrive as Google "establishment" (venue). Still expose
    // them on the landmark line so Create’s LANDMARK field fills when tapped.
    const landmarkHint = /\b(garden|stadium|arena|park|tower|bridge|museum|cathedral|monument)\b/i.test(
        primary,
    );

    // Discover venue/landmark feeds keep the short tag; city/region stay on location.
    const location =
        isVenue || isLandmark
            ? [city, regional, national]
                  .filter((part, idx, all) => part && all.findIndex((p) => p?.toLowerCase() === part.toLowerCase()) === idx)
                  .slice(0, 2)
                  .join(', ') ||
              selection.label ||
              primary
            : selection.label || parsed.displayName || primary;

    return {
        location: clean(location),
        venue: isVenue ? primary : '',
        landmark: isLandmark || (isVenue && landmarkHint) ? primary : '',
        placeId: selection.placeId || geo.placeId || clean(s.place_id) || undefined,
        latitude: geo.latitude,
        longitude: geo.longitude,
        city,
        regional: regional || null,
        national,
    };
}

/** Primary place name (e.g. "Aviva Stadium") — never the parent city line. */
function suggestionPrimaryName(s: LocationSuggestion): string {
    const fromDisplay = clean(s.display_name);
    if (fromDisplay) return fromDisplay;
    const fromName = clean(s.name).split(',')[0];
    if (fromName) return fromName;
    return '';
}

/**
 * Label written into the focused Create field after a Discover-parity pick.
 * Venue/landmark modes must keep the place name even when Google classifies the
 * hit as landmark/establishment (otherwise VENUE falls back to "Dublin 4").
 */
export function composerFieldLabelFromSuggestion(
    s: LocationSuggestion,
    mode: 'location' | 'venue' | 'landmark' | 'all',
): string {
    const fields = composerPlaceFieldsFromSuggestion(s);
    const primary = suggestionPrimaryName(s);
    if (mode === 'venue') {
        return fields.venue || primary || fields.landmark || fields.location;
    }
    if (mode === 'landmark') {
        return fields.landmark || primary || fields.venue || fields.location;
    }
    return fields.location;
}
