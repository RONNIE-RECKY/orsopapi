import type {
  AdminBillingOverviewDTO,
  AdminBillingRowDTO,
  AdminMobilePaymentRowDTO,
  AdminOrderRowDTO,
  AdminProviderDetailDTO,
  AdminProviderRowDTO,
  AdminRequestRowDTO,
  AdminStatsDTO,
  BillingStanding,
  BillingSummaryDTO,
  LiveMapDTO,
  MobilePaymentDTO,
  MobilePaymentPurpose,
  MobilePaymentStatus,
  OrderStatus,
  Paginated,
  PaymentMethod,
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

export function useOrders(filters: { status?: OrderStatus; page: number }) {
  return useQuery({
    queryKey: ['orders', filters],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<Paginated<AdminOrderRowDTO>>('/v1/admin/orders', { ...filters, pageSize: 25 }),
    refetchInterval: 30_000,
  });
}

export function useLiveMap() {
  return useQuery({
    queryKey: ['live'],
    queryFn: () => api.get<LiveMapDTO>('/v1/admin/live'),
    refetchInterval: 10_000,
  });
}

/* ---------- Billing ---------- */

export function useBillingOverview() {
  return useQuery({
    queryKey: ['billing', 'overview'],
    queryFn: () => api.get<AdminBillingOverviewDTO>('/v1/admin/billing/overview'),
    refetchInterval: 60_000,
  });
}

export function useBillingAccounts(filters: { standing?: BillingStanding; q?: string; page: number }) {
  return useQuery({
    queryKey: ['billing', 'accounts', filters],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<Paginated<AdminBillingRowDTO>>('/v1/admin/billing/accounts', { ...filters, pageSize: 25 }),
  });
}

export function useProviderBilling(providerId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['billing', 'provider', providerId],
    enabled,
    queryFn: () => api.get<BillingSummaryDTO>(`/v1/admin/billing/providers/${providerId}`),
  });
}

function useRefreshBilling(providerId?: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['billing'] });
    void qc.invalidateQueries({ queryKey: ['stats'] });
    if (providerId) void qc.invalidateQueries({ queryKey: ['provider', providerId] });
  };
}

export function useRecordPayment(providerId: string) {
  const refresh = useRefreshBilling(providerId);
  return useMutation({
    mutationFn: (input: { amount: number; method: PaymentMethod; reference: string; note?: string | null }) =>
      api.post<BillingSummaryDTO>(`/v1/admin/billing/providers/${providerId}/payments`, input),
    onSettled: refresh,
  });
}

export function useRecordPayout(providerId: string) {
  const refresh = useRefreshBilling(providerId);
  return useMutation({
    mutationFn: (input: { amount: number; method: PaymentMethod; reference: string; note?: string | null }) =>
      api.post<BillingSummaryDTO>(`/v1/admin/billing/providers/${providerId}/payouts`, input),
    onSettled: refresh,
  });
}

export function useAdjustBalance(providerId: string) {
  const refresh = useRefreshBilling(providerId);
  return useMutation({
    mutationFn: (input: { amount: number; description: string }) =>
      api.post<BillingSummaryDTO>(`/v1/admin/billing/providers/${providerId}/adjustments`, input),
    onSettled: refresh,
  });
}

export function useDecidePayment() {
  const refresh = useRefreshBilling();
  return useMutation({
    mutationFn: (input: { paymentId: string; decision: 'confirm' | 'fail'; note?: string | null }) =>
      api.post(`/v1/admin/billing/payments/${input.paymentId}/decision`, {
        decision: input.decision,
        note: input.note,
      }),
    onSettled: refresh,
  });
}

/* ---------- Payments made in the app ---------- */

export function useMobilePayments(filters: {
  status?: MobilePaymentStatus;
  purpose?: MobilePaymentPurpose;
  page: number;
}) {
  return useQuery({
    queryKey: ['mobile-payments', filters],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.get<Paginated<AdminMobilePaymentRowDTO>>('/v1/admin/mobile-payments', { ...filters, pageSize: 25 }),
    refetchInterval: 30_000,
  });
}

export function useMarkRefunded() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { paymentId: string; reference: string }) =>
      api.post<MobilePaymentDTO>(`/v1/admin/mobile-payments/${input.paymentId}/refunded`, {
        reference: input.reference,
      }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-payments'] });
      void qc.invalidateQueries({ queryKey: ['billing', 'overview'] });
    },
  });
}
