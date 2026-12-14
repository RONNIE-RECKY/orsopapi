import { colors, EmptyState, Segmented, space } from '@okoa/mobile';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useOrders } from '@/api';
import { OrderCard } from '@/components/OrderCard';

type Scope = 'open' | 'history';

export default function Orders() {
  const [scope, setScope] = useState<Scope>('open');
  const orders = useOrders(scope);
  const open = useOrders('open');
  const waiting = open.data?.filter((o) => o.status === 'placed').length ?? 0;

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={orders.data ?? []}
      keyExtractor={(o) => o.id}
      renderItem={({ item }) => <OrderCard order={item} />}
      refreshControl={
        <RefreshControl
          refreshing={orders.isRefetching}
          onRefresh={() => void orders.refetch()}
          tintColor={colors.brand}
        />
      }
      ListHeaderComponent={
        <View style={{ marginBottom: space.xs }}>
          <Segmented<Scope>
            value={scope}
            onChange={setScope}
            options={[
              { value: 'open', label: 'Open', badge: waiting },
              { value: 'history', label: 'History' },
            ]}
          />
        </View>
      }
      ListEmptyComponent={
        orders.isPending ? undefined : scope === 'open' ? (
          <EmptyState
            icon="cart-outline"
            art="orders"
            title="No open orders"
            body="When a driver orders a part or service from your shop it appears here. New orders also ring your phone."
          />
        ) : (
          <EmptyState
            icon="time-outline"
            art="activity"
            title="No past orders yet"
            body="Completed, declined and cancelled orders are kept here."
          />
        )
      }
    />
  );
}
