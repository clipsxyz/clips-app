/**
 * react-native-video 6.19.2 delivers ExoPlayer READY on the main looper after
 * releasePlayer() has already set `player` to null. Scrolling the feed unmounts
 * the surface in that window and videoLoaded() crashes the process.
 */
import fs from 'node:fs';
import path from 'node:path';

const javaPath = path.join(
    process.cwd(),
    'node_modules/react-native-video/android/src/main/java/com/brentvatne/exoplayer/ReactExoplayerView.java',
);
if (!fs.existsSync(javaPath)) {
    process.exit(0);
}

const text = fs.readFileSync(javaPath, 'utf8');
const already =
    'private void videoLoaded() {\n        if (player == null) {\n            return;\n        }\n        if (!player.isPlayingAd() && loadVideoStarted) {';
if (text.includes(already)) {
    process.exit(0);
}

const needle =
    'private void videoLoaded() {\n        if (!player.isPlayingAd() && loadVideoStarted) {';
if (!text.includes(needle)) {
    console.warn(
        'react-native-video videoLoaded() did not match; release-race patch was not applied',
    );
    process.exit(0);
}

const next = text.replace(
    needle,
    already,
);
fs.writeFileSync(javaPath, next);
console.log('Patched react-native-video so a released player cannot crash the feed');
