import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import FeedRepeatIcon from './FeedRepeatIcon.native';

export type ProfileIconTab = {
    id: string;
    accessibilityLabel: string;
    icon: string | 'reclip';
};

type Props = {
    tabs: ProfileIconTab[];
    activeId: string;
    onChange: (id: string) => void;
};

const ACTIVE = '#FFFFFF';
const INACTIVE = 'rgba(255,255,255,0.42)';

/** Full-width icon tabs for Own Profile and View Profile grids. */
export default function ProfileIconTabBar({ tabs, activeId, onChange }: Props) {
    return (
        <View style={styles.row} accessibilityRole="tablist">
            {tabs.map((tab) => {
                const selected = tab.id === activeId;
                const color = selected ? ACTIVE : INACTIVE;
                return (
                    <TouchableOpacity
                        key={tab.id}
                        style={styles.slot}
                        onPress={() => onChange(tab.id)}
                        accessibilityRole="tab"
                        accessibilityLabel={tab.accessibilityLabel}
                        accessibilityState={{ selected }}
                    >
                        {tab.icon === 'reclip' ? (
                            <FeedRepeatIcon size={22} color={color} strokeWidth={1.9} />
                        ) : (
                            <Icon name={tab.icon} size={22} color={color} />
                        )}
                        <View style={[styles.indicator, selected && styles.indicatorActive]} />
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'stretch',
        justifyContent: 'space-around',
        width: '100%',
        paddingBottom: 8,
    },
    slot: {
        flex: 1,
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 6,
    },
    indicator: {
        marginTop: 6,
        width: 18,
        height: 2,
        borderRadius: 1,
        backgroundColor: 'transparent',
    },
    indicatorActive: {
        backgroundColor: ACTIVE,
    },
});
