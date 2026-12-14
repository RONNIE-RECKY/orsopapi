import {
  Appear,
  Chip,
  colors,
  EmptyState,
  Icon,
  Notice,
  PartsArt,
  radius,
  Row,
  Segmented,
  space,
  Text,
  TextField,
  useCurrentLocation,
} from '@okoa/mobile';
import { categoriesOf, CATEGORY_CONFIG, type CatalogCategory, type CatalogKind } from '@okoa/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useShopItems } from '@/api';
import { ShopItemCard } from '@/components/ShopItemCard';

type Sort = 'distance' | 'price';

export default function Shop() {
  const here = useCurrentLocation();
  const [kind, setKind] = useState<CatalogKind>('part');
  const [category, setCategory] = useState<CatalogCategory | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('distance');

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const items = useShopItems({ kind, category, q, sort }, here.location);

  function changeKind(next: CatalogKind) {
    setKind(next);
    setCategory(undefined);
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={items.data ?? []}
      keyExtractor={(i) => i.id}
      renderItem={({ item, index }) => (
        <Appear index={index}>
          <ShopItemCard item={item} />
        </Appear>
      )}
      keyboardShouldPersistTaps="handled"
      refreshing={items.isRefetching}
      onRefresh={() => void items.refetch()}
      ListHeaderComponent={
        <View style={{ gap: space.md, marginBottom: space.xs }}>
          <Appear rise={false} style={styles.banner}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="heading" color="#fff">
                Parts and car services
              </Text>
              <Text variant="caption" color="rgba(255,255,255,0.85)">
                Each shop sets its own prices, and many will fit what they sell.
              </Text>
            </View>
            <PartsArt width={92} />
          </Appear>
          <TextField
            value={search}
            onChangeText={setSearch}
            placeholder={kind === 'part' ? 'Search parts, brands or your car model' : 'Search services'}
            returnKeyType="search"
            autoCorrect={false}
            prefix={<Icon name="search" size={18} color={colors.muted} />}
          />
          <Segmented<CatalogKind>
            value={kind}
            onChange={changeKind}
            options={[
              { value: 'part', label: 'Spare parts' },
              { value: 'service', label: 'Car services' },
            ]}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.sm }}
            style={{ marginHorizontal: -space.lg }}
          >
            <View style={{ width: space.lg - space.sm }} />
            <Chip label="All" selected={!category} onPress={() => setCategory(undefined)} />
            {categoriesOf(kind).map((c) => (
              <Chip
                key={c}
                label={CATEGORY_CONFIG[c].label}
                selected={category === c}
                onPress={() => setCategory(category === c ? undefined : c)}
              />
            ))}
            <View style={{ width: space.lg - space.sm }} />
          </ScrollView>
          <Row justify="space-between">
            <Text variant="caption" color={colors.muted}>
              {items.data ? `${items.data.length} from verified businesses nearby` : ' '}
            </Text>
            <Text
              variant="label"
              color={colors.brand}
              onPress={() => setSort(sort === 'distance' ? 'price' : 'distance')}
              accessibilityRole="button"
            >
              {sort === 'distance' ? 'Nearest first' : 'Cheapest first'}
            </Text>
          </Row>
          {here.status === 'denied' ? (
            <Notice
              tone="warning"
              title="Turn on location to see shops near you"
              body="We use it to show the nearest parts dealers and garages."
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        items.isPending ? (
          here.status === 'denied' ? undefined : (
            <ActivityIndicator color={colors.brand} style={{ marginTop: space.xxl }} />
          )
        ) : (
          <EmptyState
            icon={kind === 'part' ? 'cog-outline' : 'construct-outline'}
            art="catalog"
            title={q ? `Nothing matches “${q}”` : 'Nothing listed nearby yet'}
            body={
              q
                ? 'Try a shorter search, another category, or your car’s make instead of the model.'
                : 'Verified businesses add new parts and services every week. Try another category.'
            }
          />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.brand,
  },
});
