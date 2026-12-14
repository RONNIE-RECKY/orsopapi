import { colors, Divider, EmptyState, Icon, Map, space, Text, TextField, useCurrentLocation } from '@okoa/mobile';
import { PROVIDER_TYPE_CONFIG, PROVIDER_TYPES, type ProviderType } from '@okoa/shared';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { usePlaces } from '@/api';
import { PlaceRow } from '@/components/PlaceRow';

export default function Places() {
  const params = useLocalSearchParams<{ type: string }>();
  const type: ProviderType = (PROVIDER_TYPES as readonly string[]).includes(params.type)
    ? (params.type as ProviderType)
    : 'mechanic';
  const config = PROVIDER_TYPE_CONFIG[type];
  const here = useCurrentLocation();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const places = usePlaces(type, here.location, q || undefined);
  const items = places.data ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <Stack.Screen options={{ title: config.plural }} />
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => <PlaceRow place={item} />}
        ItemSeparatorComponent={() => <Divider inset={space.lg} />}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <Map
              style={{ height: 180 }}
              center={here.location}
              markers={items.slice(0, 15).map((p) => ({
                id: p.id,
                coordinate: p.location,
                kind: 'place' as const,
                onPress: () => router.push(`/place/${p.id}`),
              }))}
            />
            <View style={{ padding: space.lg, gap: space.sm }}>
              <TextField
                value={search}
                onChangeText={setSearch}
                placeholder={`Search ${config.plural.toLowerCase()} or services`}
                returnKeyType="search"
                prefix={<Icon name="search" size={18} color={colors.subtle} />}
              />
              <Text variant="caption" color={colors.muted}>
                Every business listed here has been verified by the Okoa team.
              </Text>
            </View>
            <Divider />
          </View>
        }
        ListEmptyComponent={
          places.isLoading || !here.location ? (
            <ActivityIndicator style={{ marginTop: space.xxl }} color={colors.brand} />
          ) : (
            <EmptyState
              icon="search"
              art="map"
              title={q ? 'No matches' : `No ${config.plural.toLowerCase()} nearby yet`}
              body={q ? 'Try a different name or service.' : 'We are onboarding new businesses every week.'}
            />
          )
        }
      />
    </View>
  );
}
