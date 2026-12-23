import React from 'react';
import { Platform, StyleSheet, TouchableOpacity } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';

type Props = {
    handle: string;
    onPress: () => void;
};

/** Paper-plane DM control overlaid on the post, top-right of the media/card. */
export default function FeedPostDmBadge({ handle, onPress }: Props) {
    return (
        <TouchableOpacity
            style={styles.btn}
            onPress={onPress}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Message ${handle}`}
        >
            <Icon name="paper-plane-outline" size={16} color="#FFFFFF" />
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    btn: {
        position: 'absolute',
        top: 10,
        right: 12,
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#3B82F6',
        zIndex: 80,
        elevation: Platform.OS === 'android' ? 80 : 0,
    },
});
