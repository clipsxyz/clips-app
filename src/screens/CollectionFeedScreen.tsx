import React, { useCallback, useEffect, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    ActivityIndicator,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect } from '@react-navigation/native';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import { useAuth } from '../context/Auth';
import { getCollection, getCollectionPosts } from '../api/collections';
import { upsertLocalPost } from '../api/posts';
import { subscribeScenesPostUpdates } from '../utils/scenesPostSyncNative';
import type { Collection, Post } from '../types';
import ProfileGridThumb from '../components/ProfileGridThumb.native';
import { ox } from '../constants/nativeOpticalScale';

export default function CollectionFeedScreen({ route, navigation }: any) {
    const collectionId = String(route.params?.collectionId ?? route.params?.slug ?? '').trim();
    const collectionName = typeof route.params?.collectionName === 'string' ? route.params.collectionName : undefined;
    const initialCollection =
        route.params?.initialCollection && typeof route.params.initialCollection === 'object'
            ? (route.params.initialCollection as Collection)
            : null;
    const { user } = useAuth();
    const [collection, setCollection] = useState<Collection | null>(initialCollection);
    const [posts, setPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(true);

    const loadCollection = useCallback(async () => {
        const lookupId = collectionId || String(initialCollection?.id ?? '').trim();
        if (!lookupId && !collectionName) {
            setCollection(initialCollection);
            setPosts([]);
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const coll =
                (await getCollection(lookupId, collectionName)) ||
                initialCollection;
            setCollection(coll);
            const collectionPosts = await getCollectionPosts(lookupId, collectionName);
            setPosts(collectionPosts);
        } catch (error) {
            console.error('Error loading collection:', error);
            setCollection(initialCollection);
            setPosts([]);
        } finally {
            setLoading(false);
        }
    }, [collectionId, collectionName, initialCollection, user?.id]);

    useEffect(() => {
        void loadCollection();
    }, [loadCollection]);

    useEffect(
        () =>
            subscribeScenesPostUpdates((updates) => {
                if (!updates.length) return;
                setPosts((prev) =>
                    prev.map((p) => {
                        const next = updates.find((u) => u.id === p.id);
                        if (!next) return p;
                        return {
                            ...p,
                            ...next,
                            stats: { ...p.stats, ...next.stats },
                        };
                    }),
                );
            }),
        [],
    );

    useFocusEffect(
        useCallback(() => {
            const lookupId = collectionId || String(initialCollection?.id ?? '').trim();
            if (!lookupId && !collectionName) return;
            void getCollectionPosts(lookupId, collectionName)
                .then(setPosts)
                .catch(() => {});
        }, [collectionId, collectionName, initialCollection, user?.id]),
    );

    const postCount = posts.length || collection?.postIds?.length || 0;

    if (loading) {
        return (
            <GazetteerScreenShell ambient={false} style={styles.shell} contentStyle={styles.loadingShell}>
                <LinearGradient colors={['#05050A', '#0B0F19']} style={StyleSheet.absoluteFill} />
                <ActivityIndicator size="large" color="#FFFFFF" />
            </GazetteerScreenShell>
        );
    }

    return (
        <GazetteerScreenShell ambient={false} style={styles.shell}>
            <LinearGradient colors={['#05050A', '#0B0F19']} style={styles.canvas}>
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    accessibilityLabel="Back"
                    style={styles.headerIconBtn}
                >
                    <Icon name="arrow-back" size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <View style={styles.headerTitleGroup}>
                    <Text style={styles.headerTitle} numberOfLines={1}>
                        {collectionName || collection?.name || 'Collection'}
                    </Text>
                    <View style={styles.countPill}>
                        <Text style={styles.countPillText}>
                            {postCount} {postCount === 1 ? 'post' : 'posts'}
                        </Text>
                    </View>
                </View>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    accessibilityLabel="Close"
                    style={styles.headerIconBtn}
                >
                    <Icon name="close" size={22} color="#FFFFFF" />
                </TouchableOpacity>
            </View>

            <FlatList
                data={posts}
                keyExtractor={(item) => item.id}
                numColumns={3}
                style={styles.list}
                contentContainerStyle={posts.length === 0 ? styles.listEmpty : undefined}
                renderItem={({ item }) => (
                    <TouchableOpacity
                        style={styles.postItem}
                        activeOpacity={0.85}
                        onPress={() => {
                            upsertLocalPost(item);
                            navigation.navigate('PostDetail', {
                                postId: item.id,
                                fromCollection: true,
                                collectionId,
                                initialPost: item,
                            });
                        }}
                    >
                        <ProfileGridThumb post={item} overlay="playViews" />
                    </TouchableOpacity>
                )}
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <Icon name="bookmark-outline" size={ox(48)} color="#94A3B8" />
                        <Text style={styles.emptyText}>No posts in this collection yet</Text>
                    </View>
                }
            />
            </LinearGradient>
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    shell: {
        flex: 1,
        backgroundColor: '#05050A',
    },
    canvas: {
        flex: 1,
    },
    loadingShell: {
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#05050A',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: '#111116',
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255,255,255,0.08)',
        gap: 10,
    },
    headerIconBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1A1A22',
    },
    headerTitleGroup: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    headerTitle: {
        flexShrink: 1,
        fontSize: 18,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    countPill: {
        flexShrink: 0,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: '#1C1C24',
        borderWidth: 1,
        borderColor: 'rgba(45,212,191,0.45)',
    },
    countPillText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '600',
    },
    list: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    listEmpty: {
        flexGrow: 1,
    },
    postItem: {
        width: '33.3333%',
        aspectRatio: 3 / 4,
        padding: 1.5,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(40),
    },
    emptyText: {
        fontSize: ox(16),
        color: '#9CA3AF',
        marginTop: ox(16),
        textAlign: 'center',
    },
});
