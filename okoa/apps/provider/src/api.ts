import { api, uploadToSignedUrl, useAuth } from '@okoa/mobile';
import type {
  DocumentType,
  LatLng,
  OfferDTO,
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
    if (job.status === 'completed') void qc.invalidateQueries({ queryKey: keys.stats });
  };
}

export function useAdvanceJob(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { status: 'en_route' | 'arrived' | 'in_progress' | 'completed'; finalAmount?: number }) =>
      api.post<ServiceRequestDTO>(`/v1/provider/jobs/${id}/status`, input),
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
