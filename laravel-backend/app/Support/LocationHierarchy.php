<?php

namespace App\Support;

/**
 * Canonical location normalizer for signup, RSS ingestion, and feed queries.
 *
 * Countries store long names + ISO-3166 alpha-2 (United States / US).
 * US state abbreviations expand only when country context is US (CA → California,
 * never confused with Canada).
 */
class LocationHierarchy
{
    /**
     * Canonical country long_name → ISO2 + aliases (lowercase).
     *
     * @var array<string, array{iso2: string, aliases: list<string>}>
     */
    private const COUNTRIES = [
        'united states' => [
            'iso2' => 'US',
            'aliases' => ['united states', 'usa', 'us', 'united states of america', 'america'],
        ],
        'united kingdom' => [
            'iso2' => 'GB',
            'aliases' => ['united kingdom', 'uk', 'gb', 'great britain', 'britain'],
        ],
        'ireland' => [
            'iso2' => 'IE',
            'aliases' => ['ireland', 'éire', 'eire', 'republic of ireland', 'ie'],
        ],
        'canada' => [
            'iso2' => 'CA',
            'aliases' => ['canada'],
        ],
        'australia' => [
            'iso2' => 'AU',
            'aliases' => ['australia', 'au'],
        ],
        'japan' => [
            'iso2' => 'JP',
            'aliases' => ['japan', 'nippon', 'nihon', 'jp'],
        ],
        'france' => [
            'iso2' => 'FR',
            'aliases' => ['france', 'fr'],
        ],
        'germany' => [
            'iso2' => 'DE',
            'aliases' => ['germany', 'deutschland', 'de'],
        ],
        'spain' => [
            'iso2' => 'ES',
            'aliases' => ['spain', 'españa', 'espana', 'es'],
        ],
        'italy' => [
            'iso2' => 'IT',
            'aliases' => ['italy', 'italia', 'it'],
        ],
        'portugal' => [
            'iso2' => 'PT',
            'aliases' => ['portugal', 'pt'],
        ],
        'netherlands' => [
            'iso2' => 'NL',
            'aliases' => ['netherlands', 'holland', 'nl'],
        ],
        'belgium' => [
            'iso2' => 'BE',
            'aliases' => ['belgium', 'be'],
        ],
        'austria' => [
            'iso2' => 'AT',
            'aliases' => ['austria', 'at'],
        ],
        'switzerland' => [
            'iso2' => 'CH',
            'aliases' => ['switzerland', 'ch'],
        ],
        'poland' => [
            'iso2' => 'PL',
            'aliases' => ['poland', 'pl'],
        ],
        'china' => [
            'iso2' => 'CN',
            'aliases' => ['china', 'cn'],
        ],
        'india' => [
            'iso2' => 'IN',
            'aliases' => ['india', 'in'],
        ],
        'brazil' => [
            'iso2' => 'BR',
            'aliases' => ['brazil', 'br'],
        ],
        'mexico' => [
            'iso2' => 'MX',
            'aliases' => ['mexico', 'mx'],
        ],
        'argentina' => [
            'iso2' => 'AR',
            'aliases' => ['argentina', 'ar'],
        ],
        'south korea' => [
            'iso2' => 'KR',
            'aliases' => ['south korea', 'korea', 'republic of korea', 'kr'],
        ],
        'new zealand' => [
            'iso2' => 'NZ',
            'aliases' => ['new zealand', 'nz'],
        ],
        'england' => [
            'iso2' => 'GB',
            'aliases' => ['england'],
        ],
        'scotland' => [
            'iso2' => 'GB',
            'aliases' => ['scotland'],
        ],
        'wales' => [
            'iso2' => 'GB',
            'aliases' => ['wales'],
        ],
    ];

    /**
     * USPS-style state abbreviations → canonical region key (US context only).
     *
     * @var array<string, string>
     */
    private const US_STATE_ABBREVS = [
        'al' => 'alabama', 'ak' => 'alaska', 'az' => 'arizona', 'ar' => 'arkansas',
        'ca' => 'california', 'co' => 'colorado', 'ct' => 'connecticut', 'de' => 'delaware',
        'fl' => 'florida', 'ga' => 'georgia', 'hi' => 'hawaii', 'id' => 'idaho',
        'il' => 'illinois', 'in' => 'indiana', 'ia' => 'iowa', 'ks' => 'kansas',
        'ky' => 'kentucky', 'la' => 'louisiana', 'me' => 'maine', 'md' => 'maryland',
        'ma' => 'massachusetts', 'mi' => 'michigan', 'mn' => 'minnesota', 'ms' => 'mississippi',
        'mo' => 'missouri', 'mt' => 'montana', 'ne' => 'nebraska', 'nv' => 'nevada',
        'nh' => 'new hampshire', 'nj' => 'new jersey', 'nm' => 'new mexico', 'ny' => 'new york',
        'nc' => 'north carolina', 'nd' => 'north dakota', 'oh' => 'ohio', 'ok' => 'oklahoma',
        'or' => 'oregon', 'pa' => 'pennsylvania', 'ri' => 'rhode island', 'sc' => 'south carolina',
        'sd' => 'south dakota', 'tn' => 'tennessee', 'tx' => 'texas', 'ut' => 'utah',
        'vt' => 'vermont', 'va' => 'virginia', 'wa' => 'washington', 'wv' => 'west virginia',
        'wi' => 'wisconsin', 'wy' => 'wyoming', 'dc' => 'district of columbia',
    ];

    /**
     * Region key → contained cities.
     *
     * @var array<string, list<string>>
     */
    private const REGION_CITIES = [
        'california' => [
            'los angeles', 'san francisco', 'san diego', 'san jose', 'sacramento',
            'oakland', 'fresno', 'long beach', 'anaheim', 'santa monica',
            'manhattan beach', 'pasadena', 'burbank', 'irvine', 'berkeley', 'ojai',
        ],
        'texas' => ['houston', 'dallas', 'austin', 'san antonio', 'fort worth', 'el paso'],
        'florida' => ['miami', 'orlando', 'tampa', 'jacksonville', 'fort lauderdale'],
        'new york' => ['new york', 'new york city', 'brooklyn', 'manhattan', 'queens', 'buffalo', 'albany'],
        'washington' => ['seattle', 'spokane', 'tacoma', 'bellevue'],
        'illinois' => ['chicago', 'springfield', 'naperville'],
        'massachusetts' => ['boston', 'cambridge', 'worcester'],
        'georgia' => ['atlanta', 'savannah', 'augusta'],
        'county dublin' => ['dublin', 'finglas', 'artane', 'ballymun', 'swords', 'tallaght', 'dún laoghaire', 'dun laoghaire'],
        'tokyo' => ['tokyo', 'shibuya', 'shinjuku', 'yokohama'],
    ];

    /**
     * Region key → aliases (full names / short forms). 2-letter US abbrevs are NOT listed
     * here — they resolve only via US_STATE_ABBREVS when iso2 === US.
     *
     * @var array<string, list<string>>
     */
    private const REGION_ALIASES = [
        'california' => ['california', 'calif'],
        'texas' => ['texas'],
        'florida' => ['florida'],
        'new york' => ['new york', 'new york state'],
        'washington' => ['washington', 'washington state'],
        'illinois' => ['illinois'],
        'massachusetts' => ['massachusetts', 'mass'],
        'georgia' => ['georgia'],
        'county dublin' => ['county dublin', 'co dublin', 'dublin'],
        'tokyo' => ['tokyo', 'tokyo prefecture', 'tokyo metropolis'],
    ];

    /**
     * Region key → parent country key.
     *
     * @var array<string, string>
     */
    private const REGION_COUNTRY = [
        'california' => 'united states',
        'texas' => 'united states',
        'florida' => 'united states',
        'new york' => 'united states',
        'washington' => 'united states',
        'illinois' => 'united states',
        'massachusetts' => 'united states',
        'georgia' => 'united states',
        'county dublin' => 'ireland',
        'tokyo' => 'japan',
    ];

    /**
     * Country key → child cities / regions used for roll-up matching.
     *
     * @var array<string, list<string>>
     */
    private const COUNTRY_CITIES = [
        'ireland' => ['dublin', 'cork', 'galway', 'limerick', 'waterford', 'kilkenny', 'belfast', 'finglas', 'artane', 'ballymun', 'oranmore', 'dún laoghaire', 'dun laoghaire', 'swords', 'tallaght', 'county dublin'],
        'spain' => ['madrid', 'barcelona', 'valencia', 'seville', 'sevilla', 'malaga', 'málaga', 'bilbao', 'granada', 'zaragoza'],
        'united kingdom' => ['london', 'manchester', 'birmingham', 'edinburgh', 'glasgow', 'liverpool', 'bristol', 'leeds', 'cardiff', 'belfast', 'newcastle'],
        'england' => ['london', 'manchester', 'birmingham', 'liverpool', 'bristol', 'leeds', 'newcastle'],
        'scotland' => ['edinburgh', 'glasgow'],
        'wales' => ['cardiff'],
        'france' => ['paris', 'lyon', 'marseille'],
        'germany' => ['berlin', 'munich', 'hamburg', 'frankfurt', 'cologne'],
        'italy' => ['rome', 'milan', 'naples', 'florence', 'venice'],
        'united states' => ['new york', 'los angeles', 'chicago', 'houston', 'miami', 'boston', 'seattle', 'san francisco', 'atlanta', 'florida', 'washington', 'texas', 'california'],
        'canada' => ['toronto', 'vancouver', 'montreal', 'calgary', 'ottawa', 'edmonton'],
        'australia' => ['sydney', 'melbourne', 'brisbane', 'perth'],
        'portugal' => ['lisbon', 'porto'],
        'netherlands' => ['amsterdam', 'rotterdam'],
        'belgium' => ['brussels'],
        'austria' => ['vienna'],
        'switzerland' => ['zurich', 'geneva'],
        'poland' => ['warsaw', 'krakow'],
        'japan' => ['tokyo', 'osaka', 'kyoto', 'yokohama', 'nagoya', 'sapporo', 'fukuoka'],
        'china' => ['beijing', 'shanghai', 'guangzhou', 'shenzhen', 'hong kong'],
        'india' => ['mumbai', 'delhi', 'bangalore', 'chennai'],
        'brazil' => ['são paulo', 'sao paulo', 'rio de janeiro'],
        'mexico' => ['mexico city', 'guadalajara', 'monterrey'],
        'argentina' => ['buenos aires'],
        'south korea' => ['seoul', 'busan', 'incheon'],
        'new zealand' => ['auckland', 'wellington', 'christchurch'],
    ];

    public static function normalize(string $value): string
    {
        return strtolower(trim($value));
    }

    /**
     * Single canonical normalizer used by signup, RSS ingestion, and feed queries.
     *
     * @return array{local:?string, regional:?string, national:?string, iso2:?string}
     */
    public static function normalizeLocation(
        ?string $local,
        ?string $regional,
        ?string $national,
        ?string $iso2 = null
    ): array {
        $localIn = self::trimOrNull($local);
        $regionalIn = self::trimOrNull($regional);
        $nationalIn = self::trimOrNull($national);
        $isoIn = self::normalizeIso2($iso2);

        // Resolve country from iso2 first, then national string, then inference.
        $countryKey = null;
        if ($isoIn !== null) {
            $countryKey = self::countryKeyForIso2($isoIn);
        }
        if ($countryKey === null && $nationalIn !== null) {
            $countryKey = self::canonicalCountryKey($nationalIn);
        }

        // Bare "CA" as national (or sole location) with no US context → Canada, not California.
        if ($countryKey === null && $nationalIn !== null && self::normalize($nationalIn) === 'ca') {
            $countryKey = 'canada';
        }
        if ($countryKey === null && $isoIn === 'CA') {
            $countryKey = 'canada';
        }

        // Expand state abbreviations only when country context is already US.
        $contextIso = $isoIn ?? self::iso2ForCountryKey($countryKey);
        $regionalKey = $regionalIn !== null
            ? self::canonicalRegionKey($regionalIn, $contextIso)
            : null;

        if ($countryKey === null && $regionalKey !== null) {
            $countryKey = self::REGION_COUNTRY[$regionalKey] ?? null;
            $contextIso = $contextIso ?? self::iso2ForCountryKey($countryKey);
        }
        if ($countryKey === null && $localIn !== null) {
            $fromCity = self::countryForCity($localIn);
            if ($fromCity !== null) {
                $countryKey = $fromCity;
            }
        }
        if ($regionalKey === null && $localIn !== null) {
            $regionalKey = self::regionForCity($localIn);
        }

        $isoOut = $isoIn ?? self::iso2ForCountryKey($countryKey);
        $nationalOut = $countryKey !== null ? self::countryDisplayName($countryKey) : $nationalIn;
        $regionalOut = $regionalKey !== null
            ? self::regionDisplayName($regionalKey)
            : ($regionalIn !== null && ! self::isUsStateAbbrev($regionalIn) ? $regionalIn : null);
        // If regional was a US abbrev under US context, regionalOut is set; if abbrev without US, drop it.
        if ($regionalOut === null && $regionalIn !== null && self::isUsStateAbbrev($regionalIn) && $isoOut === 'US') {
            $mapped = self::US_STATE_ABBREVS[self::normalize($regionalIn)] ?? null;
            $regionalOut = $mapped !== null ? self::regionDisplayName($mapped) : $regionalIn;
        }

        $localOut = $localIn;
        if ($localOut !== null) {
            $localOut = self::titleCasePlace($localOut);
        }

        return [
            'local' => $localOut,
            'regional' => $regionalOut,
            'national' => $nationalOut,
            'iso2' => $isoOut,
        ];
    }

    /**
     * @return array{local:?string, regional:?string, national:?string, iso2:?string}
     */
    public static function normalizeProfileLocations(?string $local, ?string $regional, ?string $national, ?string $iso2 = null): array
    {
        return self::normalizeLocation($local, $regional, $national, $iso2);
    }

    public static function normalizeIso2(?string $iso2): ?string
    {
        $code = strtoupper(trim((string) $iso2));
        if ($code === '' || ! preg_match('/^[A-Z]{2}$/', $code)) {
            return null;
        }

        return $code;
    }

    public static function canonicalCountryKey(string $filter): ?string
    {
        $key = self::normalize($filter);
        if ($key === '') {
            return null;
        }
        // ISO2 short-circuit (CA → canada, US → united states, GB → united kingdom).
        if (preg_match('/^[a-z]{2}$/', $key)) {
            $fromIso = self::countryKeyForIso2(strtoupper($key));
            if ($fromIso !== null) {
                return $fromIso;
            }
        }
        if (isset(self::COUNTRIES[$key])) {
            return $key;
        }
        foreach (self::COUNTRIES as $country => $meta) {
            if (in_array($key, $meta['aliases'], true)) {
                return $country;
            }
        }

        return null;
    }

    /**
     * Resolve region key. US state abbreviations (CA, NY, TX…) only when $iso2 === 'US'.
     */
    public static function canonicalRegionKey(string $filter, ?string $iso2 = null): ?string
    {
        $key = self::normalize($filter);
        if ($key === '') {
            return null;
        }

        $iso = self::normalizeIso2($iso2);

        // Never treat bare "CA" as California unless US context — CA is Canada's ISO2.
        if ($iso === 'US' && isset(self::US_STATE_ABBREVS[$key])) {
            return self::US_STATE_ABBREVS[$key];
        }

        if (isset(self::REGION_CITIES[$key]) || isset(self::REGION_ALIASES[$key])) {
            return $key;
        }
        foreach (self::REGION_ALIASES as $region => $aliases) {
            if (in_array($key, $aliases, true)) {
                return $region;
            }
        }

        // Non-abbrev full names that match US state long names even without iso2.
        if (isset(self::REGION_COUNTRY[$key])) {
            return $key;
        }
        foreach (self::US_STATE_ABBREVS as $abbrev => $region) {
            if ($key === $region) {
                return $region;
            }
        }

        return null;
    }

    public static function canonicalizeRegionDisplay(?string $value, ?string $iso2 = null): ?string
    {
        $raw = self::trimOrNull($value);
        if ($raw === null) {
            return null;
        }
        $canon = self::canonicalRegionKey($raw, $iso2);
        if ($canon === null) {
            return $raw;
        }

        return self::regionDisplayName($canon);
    }

    public static function canonicalizeCountryDisplay(?string $value): ?string
    {
        $raw = self::trimOrNull($value);
        if ($raw === null) {
            return null;
        }
        $key = self::canonicalCountryKey($raw);

        return $key !== null ? self::countryDisplayName($key) : $raw;
    }

    public static function isCountry(string $filter): bool
    {
        return self::canonicalCountryKey($filter) !== null;
    }

    public static function isRegion(string $filter, ?string $iso2 = null): bool
    {
        return self::canonicalRegionKey($filter, $iso2) !== null;
    }

    /**
     * @return list<string>
     */
    public static function countryAliases(string $filter): array
    {
        $key = self::canonicalCountryKey($filter);
        if ($key === null) {
            $norm = self::normalize($filter);

            return $norm !== '' ? [$norm] : [];
        }
        $aliases = self::COUNTRIES[$key]['aliases'] ?? [$key];
        $iso = self::COUNTRIES[$key]['iso2'] ?? null;
        $out = array_merge($aliases, [$key, self::countryDisplayName($key)]);
        if ($iso !== null) {
            $out[] = $iso;
            $out[] = strtolower($iso);
        }

        return array_values(array_unique(array_map([self::class, 'normalize'], $out)));
    }

    /**
     * @return list<string>
     */
    public static function regionAliases(string $filter, ?string $iso2 = null): array
    {
        $canon = self::canonicalRegionKey($filter, $iso2);
        if ($canon === null) {
            $key = self::normalize($filter);

            return $key !== '' ? [$key] : [];
        }
        // Do not emit USPS 2-letter codes here — CA/GA/… collide with ISO country
        // codes (Canada, Gabon, …) and would pollute feed matching on location_iso2.
        $aliases = self::REGION_ALIASES[$canon] ?? [$canon];
        $out = array_merge($aliases, [$canon, self::regionDisplayName($canon)]);

        return array_values(array_unique(array_map([self::class, 'normalize'], $out)));
    }

    /**
     * @return list<string>
     */
    public static function citiesForCountry(string $filter): array
    {
        $key = self::canonicalCountryKey($filter);
        if ($key === null) {
            return [];
        }

        return self::COUNTRY_CITIES[$key] ?? [];
    }

    /**
     * @return list<string>
     */
    public static function citiesForRegion(string $filter, ?string $iso2 = null): array
    {
        $canon = self::canonicalRegionKey($filter, $iso2);

        return $canon !== null ? (self::REGION_CITIES[$canon] ?? []) : [];
    }

    public static function countryForCity(string $city): ?string
    {
        $needle = self::normalize($city);
        if ($needle === '') {
            return null;
        }

        foreach (self::COUNTRY_CITIES as $country => $cities) {
            if (in_array($needle, $cities, true)) {
                return $country;
            }
        }

        $region = self::regionForCity($needle);
        if ($region !== null && isset(self::REGION_COUNTRY[$region])) {
            return self::REGION_COUNTRY[$region];
        }

        return null;
    }

    public static function regionForCity(string $city): ?string
    {
        $needle = self::normalize($city);
        if ($needle === '') {
            return null;
        }

        $asRegion = self::canonicalRegionKey($needle, null);
        if ($asRegion !== null && isset(self::REGION_CITIES[$asRegion])) {
            return $asRegion;
        }

        foreach (self::REGION_CITIES as $region => $cities) {
            if (in_array($needle, $cities, true)) {
                return $region;
            }
        }

        return null;
    }

    public static function iso2ForCountryKey(?string $countryKey): ?string
    {
        if ($countryKey === null || $countryKey === '') {
            return null;
        }

        return self::COUNTRIES[$countryKey]['iso2'] ?? null;
    }

    public static function countryKeyForIso2(string $iso2): ?string
    {
        $code = strtoupper(trim($iso2));
        foreach (self::COUNTRIES as $country => $meta) {
            if (($meta['iso2'] ?? '') === $code) {
                // Prefer sovereign long names over England/Scotland/Wales for GB.
                if ($code === 'GB' && in_array($country, ['england', 'scotland', 'wales'], true)) {
                    continue;
                }

                return $country;
            }
        }

        return null;
    }

    /**
     * Expand a feed filter into match needles (canonical names, aliases, iso2, children).
     *
     * @return list<string>
     */
    public static function needlesForLocationFilter(string $filter): array
    {
        $raw = trim($filter);
        $key = self::normalize($raw);
        if ($key === '') {
            return [];
        }

        $needles = [$raw, $key];
        $countryKey = self::canonicalCountryKey($key);
        $regionKey = null;

        // Bare CA / US / GB / IE → country (iso2), not US state.
        if ($countryKey !== null) {
            $needles = array_merge(
                $needles,
                self::countryAliases($countryKey),
                self::citiesForCountry($countryKey),
                [self::countryDisplayName($countryKey)]
            );
            $iso = self::iso2ForCountryKey($countryKey);
            if ($iso !== null) {
                $needles[] = $iso;
                $needles[] = strtolower($iso);
            }
            foreach (self::citiesForCountry($countryKey) as $child) {
                if (self::isRegion($child, $iso)) {
                    $needles = array_merge(
                        $needles,
                        self::regionAliases($child, $iso),
                        self::citiesForRegion($child, $iso),
                        [self::canonicalizeRegionDisplay($child, $iso) ?? $child]
                    );
                }
            }
        } else {
            // Region: try with US context for known US long names; abbrevs need explicit US.
            $regionKey = self::canonicalRegionKey($key, null);
            if ($regionKey === null && isset(self::US_STATE_ABBREVS[$key])) {
                // Ambiguous abbrev without country: do NOT expand (CA ≠ California here).
                $regionKey = null;
            }
            // Full state names like "California" resolve without iso2.
            if ($regionKey === null) {
                foreach (self::US_STATE_ABBREVS as $region) {
                    if ($key === $region) {
                        $regionKey = $region;
                        break;
                    }
                }
            }
            if ($regionKey !== null) {
                $parentIso = self::iso2ForCountryKey(self::REGION_COUNTRY[$regionKey] ?? null);
                $needles = array_merge(
                    $needles,
                    self::regionAliases($regionKey, $parentIso),
                    self::citiesForRegion($regionKey, $parentIso),
                    [self::regionDisplayName($regionKey)]
                );
                if ($parentIso !== null) {
                    $needles[] = $parentIso;
                    $needles[] = strtolower($parentIso);
                }
                $parentCountry = self::REGION_COUNTRY[$regionKey] ?? null;
                if ($parentCountry !== null) {
                    $needles[] = self::countryDisplayName($parentCountry);
                    $needles = array_merge($needles, self::countryAliases($parentCountry));
                }
            } else {
                $parentRegion = self::regionForCity($key);
                if ($parentRegion !== null) {
                    $needles[] = $key;
                    $needles[] = self::regionDisplayName($parentRegion);
                }
            }
        }

        $unique = [];
        foreach ($needles as $needle) {
            $needle = trim((string) $needle);
            if ($needle === '') {
                continue;
            }
            $unique[self::normalize($needle)] = $needle;
        }

        return array_values($unique);
    }

    /**
     * @return array{local: string, regional: string, national: string}
     */
    public static function parseLabel(string $label): array
    {
        $parser = new \App\Services\PlaceFeedLevelParser;
        $levels = $parser->parse([], $label);

        $normalized = self::normalizeLocation(
            trim((string) ($levels['local'] ?? '')) ?: null,
            trim((string) ($levels['regional'] ?? '')) ?: null,
            trim((string) ($levels['national'] ?? '')) ?: null,
            null
        );

        if (($normalized['national'] ?? null) === null) {
            $inferred = self::countryForCity((string) ($normalized['regional'] ?? ''))
                ?? self::countryForCity((string) ($normalized['local'] ?? ''))
                ?? self::countryForCity($label);
            if ($inferred) {
                $normalized['national'] = self::countryDisplayName($inferred);
                $normalized['iso2'] = self::iso2ForCountryKey($inferred);
            }
        }

        return [
            'local' => (string) ($normalized['local'] ?? ''),
            'regional' => (string) ($normalized['regional'] ?? ''),
            'national' => (string) ($normalized['national'] ?? ''),
        ];
    }

    public static function composeLabel(?string $label, ?string $local, ?string $regional, ?string $national): string
    {
        $parts = [];
        foreach ([$label, $local, $regional, $national] as $part) {
            $part = trim((string) $part);
            if ($part === '') {
                continue;
            }
            foreach ($parts as $existing) {
                if (strcasecmp($existing, $part) === 0 || stripos($existing, $part) !== false) {
                    continue 2;
                }
            }
            $parts[] = $part;
        }

        return implode(', ', $parts);
    }

    private static function countryDisplayName(string $countryKey): string
    {
        return match ($countryKey) {
            'united states' => 'United States',
            'united kingdom' => 'United Kingdom',
            'south korea' => 'South Korea',
            'new zealand' => 'New Zealand',
            default => self::titleCasePlace($countryKey),
        };
    }

    private static function regionDisplayName(string $regionKey): string
    {
        return match ($regionKey) {
            'new york' => 'New York',
            'county dublin' => 'County Dublin',
            'district of columbia' => 'District of Columbia',
            'new hampshire' => 'New Hampshire',
            'new jersey' => 'New Jersey',
            'new mexico' => 'New Mexico',
            'north carolina' => 'North Carolina',
            'north dakota' => 'North Dakota',
            'rhode island' => 'Rhode Island',
            'south carolina' => 'South Carolina',
            'south dakota' => 'South Dakota',
            'west virginia' => 'West Virginia',
            default => self::titleCasePlace($regionKey),
        };
    }

    private static function isUsStateAbbrev(string $value): bool
    {
        return isset(self::US_STATE_ABBREVS[self::normalize($value)]);
    }

    private static function trimOrNull(?string $value): ?string
    {
        $trimmed = trim((string) $value);

        return $trimmed !== '' ? $trimmed : null;
    }

    private static function titleCasePlace(string $value): string
    {
        $value = trim($value);
        if ($value === '') {
            return $value;
        }
        if (preg_match('/^[A-Z]{2}$/', $value)) {
            return $value;
        }

        return implode(' ', array_map(
            static function (string $part): string {
                if ($part === '') {
                    return $part;
                }
                if (strcasecmp($part, 'of') === 0) {
                    return 'of';
                }

                return mb_strtoupper(mb_substr($part, 0, 1)).mb_strtolower(mb_substr($part, 1));
            },
            preg_split('/\s+/', $value) ?: [$value]
        ));
    }
}
