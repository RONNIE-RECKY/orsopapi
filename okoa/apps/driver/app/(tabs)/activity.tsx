import { Button, colors, EmptyState, SectionTitle, space } from '@okoa/mobile';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useActiveRequest, useRequestHistory } from '@/api';
import { RequestCard } from '@/components/RequestCard';

export default function Activity() {
  const active = useActiveRequest();
  const history = useRequestHistory();
  const refreshing = active.isRefetching || history.isRefetching;

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={history.data ?? []}
      keyExtractor={(r) => r.id}
      renderItem={({ item }) => <RequestCard request={item} />}
      refreshing={refreshing}
      onRefresh={() => {
        void active.refetch();
        void history.refetch();
      }}
      ListHeaderComponent={
        active.data ? (
          <View style={{ marginBottom: space.md }}>
            <SectionTitle>In progress</SectionTitle>
            <RequestCard request={active.data} highlight />
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        history.isLoading ? (
          <ActivityIndicator color={colors.brand} style={{ marginTop: space.xxl }} />
        ) : active.data ? undefined : (
          <EmptyState
            icon="car-outline"
            title="No requests yet"
            body="When you request a mechanic, tow or fuel, it will show up here."
            action={<Button title="Get help now" size="md" onPress={() => router.push('/')} />}
          />
        )
      }
    />
  );
}
