import { api, uploadToSignedUrl, useAuth } from '@okoa/mobile';
import type {
  BillingPayResultDTO,
  BillingSummaryDTO,
  CatalogItemDTO,
  CatalogItemInput,
  DocumentType,
  LatLng,
  MobilePaymentDTO,
  OfferDTO,
  OrderDTO,
  OrderStatusInput,
  ProviderCreateInput,
  ProviderProfileDTO,
  ProviderStatsDTO,
  ProviderUpdateInput,
  PresignedUploadDTO,
  ServiceRequestDTO,
  UploadMimeType,
} from '@okoa/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

export const keys = {
  profile: ['provider'] as const,
  stats: ['provider', 'stats'] as const,
  offers: ['provider', 'offers'] as const,
  jobs: (scope: 'active' | 'history') => ['jobs', scope] as const,
  job: (id: string) => ['job', id] as const,
  catalog: ['provider', 'catalog'] as const,
  orders: (scope: 'open' | 'history') => ['orders', scope] as const,
  order: (id: string) => ['order', id] as const,
  billing: ['provider', 'billing'] as const,
  payment: (id: string) => ['payment', id] as const,
};

/* ---------- Business profile ---------- */

export function useProviderProfile() {
  const signedIn = useAuth((s) => s.status === 'signedIn');
  return useQuery({
    queryKey: keys.profile,
    enabled: signedIn,
    queryFn: async () => (await api.get<{ provider: ProviderProfileDTO | null }>('/v1/provider')).provider,
  });
}

function setProfile(qc: QueryClient) {
  return (profile: ProviderProfileDTO) => qc.setQueryData(keys.profile, profile);
}

export function useCreateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProviderCreateInput) => api.post<ProviderProfileDTO>('/v1/provider', input),
    onSuccess: setProfile(qc),
  });
}

export function useUpdateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProviderUpdateInput) => api.patch<ProviderProfileDTO>('/v1/provider', input),
    onSuccess: setProfile(qc),
  });
}

export function useSubmitForReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ProviderProfileDTO>('/v1/provider/submit'),
    onSuccess: setProfile(qc),
  });
}

export interface PickedFile {
  uri: string;
  name: string;
  mimeType: UploadMimeType;
  size: number;
}

export function useUploadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ type, file }: { type: DocumentType; file: PickedFile }) => {
      const target = await api.post<PresignedUploadDTO>('/v1/provider/documents/presign', {
        fileName: file.name,
        contentType: file.mimeType,
        sizeBytes: file.size,
      });
      await uploadToSignedUrl(file.uri, target);
      return api.post<ProviderProfileDTO>('/v1/provider/documents', {
        type,
        fileKey: target.key,
        fileName: file.name,
        mimeType: file.mimeType,
        sizeBytes: file.size,
      });
    },
    onSuccess: setProfile(qc),
  });
}

export function useSetAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { online: boolean; location?: LatLng }) =>
      api.post<ProviderProfileDTO>('/v1/provider/availability', input),
    onSuccess: setProfile(qc),
  });
}

export function useStats() {
  return useQuery({
    queryKey: keys.stats,
    queryFn: () => api.get<ProviderStatsDTO>('/v1/provider/stats'),
    refetchInterval: 60_000,
  });
}

/* ---------- Offers and jobs ---------- */

export function useOffers(enabled: boolean) {
  return useQuery({
    queryKey: keys.offers,
    enabled,
    queryFn: () => api.get<OfferDTO[]>('/v1/provider/offers'),
    // Offers arrive over the socket; this catches any missed while reconnecting.
    refetchInterval: enabled ? 20_000 : false,
  });
}

export function useAcceptOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (offerId: string) => api.post<ServiceRequestDTO>(`/v1/provider/offers/${offerId}/accept`),
    onSuccess: (job) => {
      qc.setQueryData(keys.job(job.id), job);
      qc.setQueryData<OfferDTO[]>(keys.offers, []);
      void qc.invalidateQueries({ queryKey: keys.jobs('active') });
    },
    onError: () => qc.invalidateQueries({ queryKey: keys.offers }),
  });
}

export function useDeclineOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (offerId: string) => api.post<void>(`/v1/provider/offers/${offerId}/decline`),
    onMutate: (offerId) =>
      qc.setQueryData<OfferDTO[]>(keys.offers, (list) => list?.filter((o) => o.id !== offerId) ?? []),
  });
}

export function useJobs(scope: 'active' | 'history') {
  return useQuery({
    queryKey: keys.jobs(scope),
    queryFn: () => api.get<ServiceRequestDTO[]>('/v1/provider/jobs', { query: { scope } }),
    refetchInterval: scope === 'active' ? 30_000 : false,
  });
}

export function useJob(id: string) {
  return useQuery({
    queryKey: keys.job(id),
    queryFn: () => api.get<ServiceRequestDTO>(`/v1/provider/jobs/${id}`),
    refetchInterval: 20_000,
  });
}

function onJobChanged(qc: QueryClient) {
  return (job: ServiceRequestDTO) => {
    qc.setQueryData(keys.job(job.id), job);
    void qc.invalidateQueries({ queryKey: ['jobs'] });
    if (job.status === 'completed') {
      void qc.invalidateQueries({ queryKey: keys.stats });
      void qc.invalidateQueries({ queryKey: keys.billing });
    }
  };
}

export function useAdvanceJob(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (status: 'en_route' | 'arrived' | 'in_progress' | 'completed') =>
      api.post<ServiceRequestDTO>(`/v1/provider/jobs/${id}/status`, { status }),
    onSuccess: onJobChanged(qc),
  });
}

/** Sends the customer what they owe. Fixed-price jobs ignore the amount. */
export function useSendBill(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repair?: number) =>
      api.post<ServiceRequestDTO>(`/v1/provider/jobs/${id}/bill`, repair === undefined ? {} : { repair }),
    onSuccess: onJobChanged(qc),
  });
}

export function useConfirmCash(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ServiceRequestDTO>(`/v1/provider/jobs/${id}/cash`),
    onSuccess: onJobChanged(qc),
  });
}

export function useCancelJob(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string | null) => api.post<ServiceRequestDTO>(`/v1/provider/jobs/${id}/cancel`, { reason }),
    onSuccess: onJobChanged(qc),
  });
}

/* ---------- Shop ---------- */

export function useCatalog() {
  return useQuery({ queryKey: keys.catalog, queryFn: () => api.get<CatalogItemDTO[]>('/v1/provider/catalog') });
}

/** `photo` is a newly picked file, null to remove the current one, or left out to keep it. */
export type CatalogItemDraft = Omit<CatalogItemInput, 'photoKey'> & { photo?: PickedFile | null };

/** Uploads a new photo first when one was picked, then creates or updates the item. */
export function useSaveCatalogItem(id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ photo, ...fields }: CatalogItemDraft) => {
      let photoKey: string | null | undefined = photo === null ? null : undefined;
      if (photo) {
        const target = await api.post<PresignedUploadDTO>('/v1/provider/catalog/photos/presign', {
          fileName: photo.name,
          contentType: photo.mimeType,
          sizeBytes: photo.size,
        });
        await uploadToSignedUrl(photo.uri, target);
        photoKey = target.key;
      }
      const body = photoKey === undefined ? fields : { ...fields, photoKey };
      return id
        ? api.patch<CatalogItemDTO>(`/v1/provider/catalog/${id}`, body)
        : api.post<CatalogItemDTO>('/v1/provider/catalog', body);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.catalog }),
  });
}

export function useDeleteCatalogItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/v1/provider/catalog/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.catalog }),
  });
}

export function useOrders(scope: 'open' | 'history') {
  return useQuery({
    queryKey: keys.orders(scope),
    queryFn: () => api.get<OrderDTO[]>('/v1/provider/orders', { query: { scope } }),
    refetchInterval: scope === 'open' ? 30_000 : false,
  });
}

export function useOrder(id: string) {
  return useQuery({
    queryKey: keys.order(id),
    queryFn: () => api.get<OrderDTO>(`/v1/provider/orders/${id}`),
  });
}

export function useAdvanceOrder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OrderStatusInput) => api.post<OrderDTO>(`/v1/provider/orders/${id}/status`, input),
    onSuccess: (order) => {
      qc.setQueryData(keys.order(order.id), order);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: keys.stats });
      if (order.status === 'completed') {
        void qc.invalidateQueries({ queryKey: keys.catalog });
        void qc.invalidateQueries({ queryKey: keys.billing });
      }
    },
  });
}

/* ---------- Billing ---------- */

export function useBilling() {
  return useQuery({ queryKey: keys.billing, queryFn: () => api.get<BillingSummaryDTO>('/v1/provider/billing') });
}

export function usePay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { amount: number; phone: string }) =>
      api.post<BillingPayResultDTO>('/v1/provider/billing/pay', input),
    onSuccess: ({ billing }) => {
      qc.setQueryData(keys.billing, billing);
      void qc.invalidateQueries({ queryKey: keys.profile });
    },
  });
}

/** Follows a mobile money payment until the payer approves or declines it. */
export function usePayment(id: string | null) {
  return useQuery({
    queryKey: keys.payment(id ?? ''),
    enabled: !!id,
    queryFn: () => api.get<MobilePaymentDTO>(`/v1/payments/${id}`),
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 3_000 : false),
  });
}
