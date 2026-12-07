import type {
  AdminProviderDetailDTO,
  AdminProviderRowDTO,
  AdminRequestRowDTO,
  AdminStatsDTO,
  Paginated,
  ProviderStatus,
  ProviderType,
  RequestStatus,
} from '@okoa/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export type Decision = 'approve' | 'request_changes' | 'reject' | 'suspend' | 'reinstate';

export function useStats() {
  return useQuery({
    queryKey: ['stats'],
    queryFn: () => api.get<AdminStatsDTO>('/v1/admin/stats'),
    refetchInterval: 30_000,
  });
}

export interface ProviderFilters {
  status?: ProviderStatus;
  type?: ProviderType;
  q?: string;
  page: number;
}

export function useProviders(filters: ProviderFilters) {
  return useQuery({
    queryKey: ['providers', filters],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<Paginated<AdminProviderRowDTO>>('/v1/admin/providers', { ...filters, pageSize: 20 }),
  });
}

export function useProvider(id: string) {
  return useQuery({
    queryKey: ['provider', id],
    queryFn: () => api.get<AdminProviderDetailDTO>(`/v1/admin/providers/${id}`),
  });
}

function useRefreshProvider(id: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['provider', id] });
    void qc.invalidateQueries({ queryKey: ['providers'] });
    void qc.invalidateQueries({ queryKey: ['stats'] });
  };
}

export function useReviewDocument(providerId: string) {
  const refresh = useRefreshProvider(providerId);
  return useMutation({
    mutationFn: (input: { documentId: string; decision: 'approve' | 'reject'; reason?: string | null }) =>
      api.post(`/v1/admin/documents/${input.documentId}/review`, { decision: input.decision, reason: input.reason }),
    onSettled: refresh,
  });
}

export function useDecide(providerId: string) {
  const refresh = useRefreshProvider(providerId);
  return useMutation({
    mutationFn: (input: { decision: Decision; reason?: string | null }) =>
      api.post(`/v1/admin/providers/${providerId}/decision`, input),
    onSettled: refresh,
  });
}

export function useRequests(filters: { status?: RequestStatus; page: number }) {
  return useQuery({
    queryKey: ['requests', filters],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<Paginated<AdminRequestRowDTO>>('/v1/admin/requests', { ...filters, pageSize: 25 }),
    refetchInterval: 20_000,
  });
}
