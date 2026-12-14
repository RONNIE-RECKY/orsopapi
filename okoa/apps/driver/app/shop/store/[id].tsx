import { colors, EmptyState, Segmented, space, useCurrentLocation } from '@okoa/mobile';
import type { CatalogKind } from '@okoa/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useShopItems } from '@/api';
import { ShopItemCard } from '@/components/ShopItemCard';

type Filter = 'all' | CatalogKind;

/** Everything one business sells, reached from an item or the business's page. */
export default function Store() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const here = useCurrentLocation();
  const [filter, setFilter] = useState<Filter>('all');
  const items = useShopItems(
    { providerId: id, kind: filter === 'all' ? undefined : filter, sort: 'price' },
    here.location,
  );

  return (
    <>
      <Stack.Screen options={{ title: name ?? 'Shop' }} />
      <FlatList
        style={{ backgroundColor: colors.canvas }}
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        data={items.data ?? []}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => <ShopItemCard item={item} showShop={false} />}
        ListHeaderComponent={
          <View style={{ marginBottom: space.xs }}>
            <Segmented<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'part', label: 'Parts' },
                { value: 'service', label: 'Services' },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          items.isPending ? (
            <ActivityIndicator color={colors.brand} style={{ marginTop: space.xxl }} />
          ) : (
            <EmptyState icon="pricetags-outline" art="catalog" title="Nothing listed here yet" />
          )
        }
      />
    </>
  );
}
