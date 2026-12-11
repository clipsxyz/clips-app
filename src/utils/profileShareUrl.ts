/** Public profile URL for share sheets (web + native). */
export function buildProfileShareUrl(handle: string): string {
    const bare = decodeURIComponent(String(handle || '').replace(/^@/, '').trim());
    return `https://gazetteer.app/user/${encodeURIComponent(bare)}`;
}

/** Gazetteer handles are `name@place`. The @ sits in front of the location only. */
export function formatProfileDisplayHandle(handle: string): string {
    return String(handle || '').replace(/^@+/, '').trim();
}

export function getProfileShareMessage(name: string): string {
    const who = String(name || '').trim() || 'this profile';
    return `Check out ${who}'s profile on Gazetteer`;
}
