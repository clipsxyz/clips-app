import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { Post } from '../types';
import { boostTileImageUri } from './BoostPostTile.native';

type Props = {
    selectedPost?: Post | null;
};

/** Compact reminder of the post being boosted, shown under the sheet title. */
export default function BoostWizardBottomSheet({ selectedPost }: Props) {
    if (!selectedPost) return null;

    const thumbnailUri = boostTileImageUri(selectedPost);
    const caption = (selectedPost.text || selectedPost.caption || 'Untitled post').trim();

    return (
        <View style={styles.chip}>
            {thumbnailUri ? (
                <Image source={{ uri: thumbnailUri }} style={styles.thumb} resizeMode="cover" />
            ) : (
                <View style={styles.thumb} />
            )}
            <Text style={styles.caption} numberOfLines={1}>
                {caption}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 12,
        backgroundColor: '#1C1C1E',
    },
    thumb: {
        width: 28,
        height: 28,
        borderRadius: 6,
        backgroundColor: '#111111',
    },
    caption: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '500',
    },
});
