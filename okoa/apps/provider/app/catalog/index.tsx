import { Button, Card, colors, EmptyState, IconBadge, Pill, radius, Row, Segmented, space, Text } from '@okoa/mobile';
import {
  CATEGORY_CONFIG,
  formatDuration,
  formatMoney,
  PART_CONDITION_LABEL,
  type CatalogItemDTO,
  type CatalogKind,
} from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Image, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCatalog } from '@/api';

type Filter = 'all' | CatalogKind;

export default function Catalog() {
  const insets = useSafeAreaInsets();
  const catalog = useCatalog();
  const [filter, setFilter] = useState<Filter>('all');
  const items = (catalog.data ?? []).filter((i) => filter === 'all' || i.kind === filter);
  const count = (kind: CatalogKind) => catalog.data?.filter((i) => i.kind === kind).length ?? 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <FlatList
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => <ItemRow item={item} />}
        refreshControl={
          <RefreshControl
            refreshing={catalog.isRefetching}
            onRefresh={() => void catalog.refetch()}
            tintColor={colors.brand}
          />
        }
        ListHeaderComponent={
          catalog.data?.length ? (
            <View style={{ gap: space.md, marginBottom: space.xs }}>
              <Text variant="caption" color={colors.muted}>
                Drivers nearby find these in the Okoa shop and order them for pickup or delivery.
              </Text>
              <Segmented<Filter>
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'part', label: `Parts (${count('part')})` },
                  { value: 'service', label: `Services (${count('service')})` },
                ]}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          catalog.isPending ? undefined : (
            <EmptyState
              icon="pricetags-outline"
              art="catalog"
              title={filter === 'all' ? 'Your shop is empty' : 'Nothing here yet'}
              body="Add the spare parts you stock and the services you offer, with your prices. Drivers nearby can then order them from the app."
            />
          )
        }
      />
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        <Button title="Add an item" icon="add" onPress={() => router.push('/catalog/new')} />
      </View>
    </View>
  );
}

function ItemRow({ item }: { item: CatalogItemDTO }) {
  const category = CATEGORY_CONFIG[item.category];
  const details = [
    category.label,
    item.kind === 'part' && item.condition ? PART_CONDITION_LABEL[item.condition] : null,
    item.kind === 'part' && item.stock !== null ? `${item.stock} in stock` : null,
    item.kind === 'service' && item.durationMinutes ? formatDuration(item.durationMinutes) : null,
  ].filter(Boolean);

  return (
    <Card onPress={() => router.push(`/catalog/${item.id}`)} style={!item.isActive && { opacity: 0.7 }}>
      <Row gap={space.md}>
        {item.photoUrl ? (
          <Image source={{ uri: item.photoUrl }} style={styles.photo} accessibilityIgnoresInvertColors />
        ) : (
          <IconBadge glyph={category.icon} size={52} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {item.name}
          </Text>
          <Text variant="caption" color={colors.muted} numberOfLines={1}>
            {details.join(' · ')}
          </Text>
          <Row gap={space.sm} style={{ marginTop: space.xs }}>
            <Text variant="bodyStrong">{formatMoney(item.price, item.currency)}</Text>
            {item.fittingPrice !== null ? (
              <Text variant="caption" color={colors.muted}>
                {item.fittingPrice ? `+ ${formatMoney(item.fittingPrice, item.currency)} fitting` : 'Free fitting'}
              </Text>
            ) : null}
            {!item.isActive ? (
              <Pill label="Hidden" />
            ) : !item.inStock ? (
              <Pill label="Out of stock" tone="warning" />
            ) : null}
          </Row>
        </View>
      </Row>
    </Card>
  );
}

const styles = StyleSheet.create({
  photo: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.line },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: colors.canvas,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
});
