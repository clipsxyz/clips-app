<?php

$defaultFeeds = [
    [
        'key' => 'rte-ireland',
        'label' => 'RTE News',
        'url' => 'https://www.rte.ie/feeds/rss/?index=/news/',
        'publisher' => 'RTÉ News',
        'location_hint' => 'Ireland',
    ],
    [
        'key' => 'thejournal-ireland',
        'label' => 'The Journal',
        'url' => 'https://www.thejournal.ie/feed/',
        'publisher' => 'The Journal',
        'location_hint' => 'Ireland',
    ],
    [
        'key' => 'guardian-world',
        'label' => 'The Guardian World',
        'url' => 'https://www.theguardian.com/world/rss',
        'publisher' => 'The Guardian',
        'location_hint' => 'World',
    ],
    [
        'key' => 'bbc-world',
        'label' => 'BBC World',
        'url' => 'https://feeds.bbci.co.uk/news/world/rss.xml',
        'publisher' => 'BBC News',
        'location_hint' => 'World',
    ],
    [
        'key' => 'euronews',
        'label' => 'Euronews',
        'url' => 'https://www.euronews.com/rss',
        'publisher' => 'Euronews',
        'location_hint' => 'World',
    ],
    [
        'key' => 'france24',
        'label' => 'France 24',
        'url' => 'https://www.france24.com/en/rss',
        'publisher' => 'France 24',
        'location_hint' => 'World',
    ],
    [
        'key' => 'abc-australia',
        'label' => 'ABC News Australia',
        'url' => 'https://www.abc.net.au/news/feed/51120/rss.xml',
        'publisher' => 'ABC News',
        'location_hint' => 'Australia',
        'country_iso' => 'AU',
    ],
    [
        'key' => 'npr-news',
        'label' => 'NPR News',
        'url' => 'https://feeds.npr.org/1001/rss.xml',
        'publisher' => 'NPR',
        'location_hint' => 'United States',
        'country_iso' => 'US',
    ],
    [
        'key' => 'the-hill',
        'label' => 'The Hill',
        'url' => 'https://thehill.com/feed/',
        'publisher' => 'The Hill',
        'location_hint' => 'United States',
        'country_iso' => 'US',
    ],
    [
        'key' => 'japan-today',
        'label' => 'Japan Today',
        'url' => 'https://japantoday.com/feed',
        'publisher' => 'Japan Today',
        'location_hint' => 'Japan',
        'country_iso' => 'JP',
    ],
    [
        'key' => 'japan-times',
        'label' => 'The Japan Times',
        'url' => 'https://www.japantimes.co.jp/feed',
        'publisher' => 'The Japan Times',
        'location_hint' => 'Japan',
        'country_iso' => 'JP',
    ],
    [
        // Guaranteed direct .mp4 enclosures for native video-player testing.
        // TED's public talks.rss currently ships audio/mpeg only.
        'key' => 'democracynow-video',
        'label' => 'Democracy Now Video',
        'url' => 'https://www.democracynow.org/podcast-video.xml',
        'publisher' => 'Democracy Now',
        'location_hint' => 'World',
    ],
    [
        // Image <enclosure> cards for crisp photo feed styling.
        'key' => 'nasa-image-of-the-day',
        'label' => 'NASA Image of the Day',
        'url' => 'https://www.nasa.gov/rss/dyn/lg_image_of_the_day.rss',
        'publisher' => 'NASA',
        'location_hint' => 'World',
    ],
];

$override = json_decode((string) env('GAZETTEER_RSS_FEEDS_JSON', ''), true);
$feeds = is_array($override) && $override !== [] ? $override : $defaultFeeds;

return [
    'enabled' => filter_var(env('ENABLE_GAZETTEER_RSS_INGESTION', false), FILTER_VALIDATE_BOOLEAN),

    'feeds' => $feeds,

    'curator' => [
        'handle' => env('GAZETTEER_RSS_CURATOR_HANDLE', 'GazetteerDigest'),
        'display_name' => env('GAZETTEER_RSS_CURATOR_NAME', 'Gazetteer Digest'),
        'email' => env('GAZETTEER_RSS_CURATOR_EMAIL', 'gazetteer-digest@gazetteer.app'),
        'bio' => env(
            'GAZETTEER_RSS_CURATOR_BIO',
            'Curated local and global headlines summarized for Gazetteer with source links.'
        ),
    ],

    'llm' => [
        'url' => env('NEWS_LLM_API_URL', 'https://api.openai.com/v1/chat/completions'),
        'key' => env('NEWS_LLM_API_KEY'),
        'model' => env('NEWS_LLM_MODEL', 'gpt-4o-mini'),
        'timeout_seconds' => (int) env('NEWS_LLM_TIMEOUT_SECONDS', 20),
    ],

    'http' => [
        'timeout_seconds' => (int) env('GAZETTEER_RSS_TIMEOUT_SECONDS', 12),
        'user_agent' => env('GAZETTEER_RSS_USER_AGENT', 'GazetteerCuratedNews/1.0'),
    ],

    // ISO-3166 alpha-2 → English country label for Google News on-demand feeds.
    'country_labels' => [
        'IE' => 'Ireland',
        'GB' => 'United Kingdom',
        'US' => 'United States',
        'JP' => 'Japan',
        'FR' => 'France',
        'DE' => 'Germany',
        'ES' => 'Spain',
        'IT' => 'Italy',
        'PT' => 'Portugal',
        'NL' => 'Netherlands',
        'BE' => 'Belgium',
        'AU' => 'Australia',
        'CA' => 'Canada',
        'NZ' => 'New Zealand',
        'IN' => 'India',
        'BR' => 'Brazil',
        'MX' => 'Mexico',
        'KR' => 'South Korea',
        'CN' => 'China',
        'AE' => 'United Arab Emirates',
    ],

    // Native Google News English editions. Unsupported hl=en-{ISO}&gl={ISO} combos
    // (e.g. en-JP) silently redirect to US top stories, so non-Anglosphere countries
    // use the search RSS endpoint instead.
    'google_news_native_editions' => [
        'US' => ['hl' => 'en-US', 'gl' => 'US', 'ceid' => 'US:en'],
        'IE' => ['hl' => 'en-IE', 'gl' => 'IE', 'ceid' => 'IE:en'],
        'GB' => ['hl' => 'en-GB', 'gl' => 'GB', 'ceid' => 'GB:en'],
        'AU' => ['hl' => 'en-AU', 'gl' => 'AU', 'ceid' => 'AU:en'],
        'CA' => ['hl' => 'en-CA', 'gl' => 'CA', 'ceid' => 'CA:en'],
        'NZ' => ['hl' => 'en-NZ', 'gl' => 'NZ', 'ceid' => 'NZ:en'],
    ],
];
