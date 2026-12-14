import { colors, EmptyState, radius, space, Text } from '@okoa/mobile';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useJobs } from '@/api';
import { JobCard } from '@/components/JobCard';

type Scope = 'active' | 'history';

export default function Jobs() {
  const [scope, setScope] = useState<Scope>('active');
  const jobs = useJobs(scope);

  return (
    <FlatList
      style={{ backgroundColor: colors.canvas }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
      data={jobs.data ?? []}
      keyExtractor={(j) => j.id}
      renderItem={({ item }) => <JobCard job={item} highlight={scope === 'active'} />}
      refreshControl={
        <RefreshControl refreshing={jobs.isRefetching} onRefresh={() => void jobs.refetch()} tintColor={colors.brand} />
      }
      ListHeaderComponent={
        <View style={styles.segment}>
          {(['active', 'history'] as const).map((s) => (
            <Pressable
              key={s}
              onPress={() => setScope(s)}
              accessibilityRole="tab"
              accessibilityState={{ selected: scope === s }}
              style={[styles.segmentItem, scope === s && styles.segmentActive]}
            >
              <Text variant="label" color={scope === s ? colors.ink : colors.muted}>
                {s === 'active' ? 'Current' : 'History'}
              </Text>
            </Pressable>
          ))}
        </View>
      }
      ListEmptyComponent={
        jobs.isPending ? undefined : scope === 'active' ? (
          <EmptyState
            icon="briefcase-outline"
            art="jobs"
            title="No job in progress"
            body="Jobs you accept from the Home screen appear here until they are finished."
          />
        ) : (
          <EmptyState
            icon="time-outline"
            art="activity"
            title="No past jobs yet"
            body="Completed and cancelled jobs are kept here with what you were paid."
          />
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  segment: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: colors.line,
    marginBottom: space.xs,
  },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: radius.sm },
  segmentActive: { backgroundColor: colors.surface },
});
