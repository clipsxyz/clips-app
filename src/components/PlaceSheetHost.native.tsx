import React, { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import PlaceSheet from './PlaceSheet.native';
import {
    closeExploreMap,
    closePlaceSheet,
    subscribeExploreMap,
    subscribePlaceSheet,
    type ExploreMapRequest,
    type PlaceSheetTarget,
} from '../utils/placeSheetSessionNative';

type MapLayer = React.ComponentType<{
    request: ExploreMapRequest;
    onClose: () => void;
}>;

/**
 * Global host so pin taps can update the Place Sheet without remounting Discover.
 * The interactive map module is required only after the first Map toggle.
 */
export default function PlaceSheetHost() {
    const [target, setTarget] = useState<PlaceSheetTarget | null>(null);
    const [mapRequest, setMapRequest] = useState<ExploreMapRequest | null>(null);
    const [MapLayer, setMapLayer] = useState<MapLayer | null>(null);
    const [mapLoadError, setMapLoadError] = useState<string | null>(null);
    const [sheetOverMap, setSheetOverMap] = useState(false);
    const mapWasOpen = useRef(false);
    const lastTargetKey = useRef<string | null>(null);

    useEffect(() => subscribePlaceSheet(setTarget), []);
    useEffect(() => subscribeExploreMap(setMapRequest), []);

    useEffect(() => {
        const open = Boolean(mapRequest);
        if (open && !mapWasOpen.current) {
            setSheetOverMap(false);
        }
        if (!open) setSheetOverMap(false);
        mapWasOpen.current = open;
    }, [mapRequest]);

    useEffect(() => {
        const key = target
            ? `${target.name}|${target.latitude ?? ''}|${target.longitude ?? ''}|${target.placeId ?? ''}`
            : null;
        if (mapRequest && key && lastTargetKey.current && key !== lastTargetKey.current) {
            setSheetOverMap(true);
        }
        lastTargetKey.current = key;
    }, [mapRequest, target]);

    useEffect(() => {
        if (!mapRequest || MapLayer) return;
        try {
            // Lazy mount: keep Explore Map off the initial Discover tree.
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const mod = require('./ExploreMapLayer.native') as { default?: MapLayer };
            if (!mod?.default) {
                setMapLoadError('Explore Map failed to load.');
                return;
            }
            setMapLoadError(null);
            setMapLayer(() => mod.default as MapLayer);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Explore Map failed to load.';
            setMapLoadError(message);
        }
    }, [MapLayer, mapRequest]);

    const mapVisible = Boolean(mapRequest);

    return (
        <>
            {mapVisible ? (
                <Modal visible animationType="fade" onRequestClose={closeExploreMap}>
                    <View style={styles.mapRoot}>
                        {MapLayer && mapRequest ? (
                            <MapLayer request={mapRequest} onClose={closeExploreMap} />
                        ) : (
                            <View style={styles.fallback}>
                                <Text style={styles.fallbackTitle}>Explore Map unavailable</Text>
                                <Text style={styles.fallbackCopy}>
                                    {mapLoadError || 'Loading map…'}
                                </Text>
                                <Pressable onPress={closeExploreMap} style={styles.fallbackBtn}>
                                    <Text style={styles.fallbackBtnText}>Close</Text>
                                </Pressable>
                            </View>
                        )}
                    </View>
                </Modal>
            ) : null}
            {target && (!mapVisible || sheetOverMap) ? (
                <PlaceSheet target={target} onClose={closePlaceSheet} />
            ) : null}
        </>
    );
}

const styles = StyleSheet.create({
    mapRoot: {
        flex: 1,
        backgroundColor: '#0B0D12',
    },
    fallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 24,
        gap: 10,
    },
    fallbackTitle: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '800',
    },
    fallbackCopy: {
        color: 'rgba(255,255,255,0.72)',
        textAlign: 'center',
    },
    fallbackBtn: {
        marginTop: 8,
        minHeight: 44,
        paddingHorizontal: 20,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    fallbackBtnText: {
        color: '#111111',
        fontWeight: '800',
    },
});
