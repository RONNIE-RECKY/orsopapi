import { Button, colors, EmptyState, SectionTitle, Segmented, space } from '@okoa/mobile';
import type { OrderDTO, ServiceRequestDTO } from '@okoa/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useActiveRequest, useOrders, useRequestHistory } from '@/api';
import { OrderCard } from '@/components/OrderCard';
import { RequestCard } from '@/components/RequestCard';

type Tab = 'requests' | 'orders';
type Row = { kind: 'request'; request: ServiceRequestDTO } | { kind: 'order'; order: OrderDTO };

export default function Activity() {
  const [tab, setTab] = useState<Tab>('requests');
  const active = useActiveRequest();
  const history = useRequestHistory();
  const openOrders = useOrders('open');
  const pastOrders = useOrders('history');

  const rows: Row[] =
    tab === 'requests'
      ? (history.data ?? []).map((request) => ({ kind: 'request', request }))
      : (pastOrders.data ?? []).map((order) => ({ kind: 'order', order }));
  const current = tab === 'requests' ? active.data : null;
  const open = tab === 'orders' ? (openOrders.data ?? []) : [];
  const loading = tab === 'requests' ? history.isLoading : pastOrders.isLoading;
  const refreshing = active.isRefetching || history.isRefetching || openOrders.isRefetching || pastOrders.isRefetching;

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={rows}
      keyExtractor={(r) => (r.kind === 'request' ? r.request.id : r.order.id)}
      renderItem={({ item }) =>
        item.kind === 'request' ? <RequestCard request={item.request} /> : <OrderCard order={item.order} />
      }
      refreshing={refreshing}
      onRefresh={() => {
        void active.refetch();
        void history.refetch();
        void openOrders.refetch();
        void pastOrders.refetch();
      }}
      ListHeaderComponent={
        <View style={{ gap: space.md, marginBottom: space.xs }}>
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'requests', label: 'Roadside help' },
              { value: 'orders', label: 'Shop orders', badge: openOrders.data?.length },
            ]}
          />
          {current ? (
            <View>
              <SectionTitle>In progress</SectionTitle>
              <RequestCard request={current} highlight />
            </View>
          ) : null}
          {open.length ? (
            <View style={{ gap: space.md }}>
              <SectionTitle>Open orders</SectionTitle>
              {open.map((o) => (
                <OrderCard key={o.id} order={o} highlight />
              ))}
            </View>
          ) : null}
          {rows.length && (current || open.length) ? <SectionTitle>Earlier</SectionTitle> : null}
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <ActivityIndicator color={colors.brand} style={{ marginTop: space.xxl }} />
        ) : current || open.length ? undefined : tab === 'requests' ? (
          <EmptyState
            icon="car-outline"
            art="activity"
            title="No requests yet"
            body="When you request a mechanic, tow or fuel, it will show up here."
            action={<Button title="Get help now" size="md" onPress={() => router.push('/')} />}
          />
        ) : (
          <EmptyState
            icon="cart-outline"
            art="orders"
            title="No orders yet"
            body="Order spare parts and book car services from verified businesses near you."
            action={<Button title="Browse the shop" size="md" onPress={() => router.push('/shop')} />}
          />
        )
      }
    />
  );
}
