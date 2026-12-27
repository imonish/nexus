import { useMutation, useQueryClient } from '@tanstack/react-query';

import { queryKeys } from '@/lib/api/queryKeys';
import type { BasketItem, BasketPatch, CheckIn, RoutineInput, UploadFile } from '@/lib/api/types';

import { refresh } from './refresh';
import { useApi } from './useApi';

/**
 * Write hooks. After a change they refresh the lists that show it (and the
 * reports, whose totals depend on it), so every screen stays in step.
 */

function useInvalidate() {
  const queryClient = useQueryClient();
  return (...keys: (readonly unknown[])[]) => refresh(queryClient, keys);
}

export function useAddBasketPhoto() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: { kind: 'meal' | 'receipt'; image: UploadFile }) =>
      api.addBasketImage(input),
    onSuccess: () => invalidate(queryKeys.allBasket(), queryKeys.allReports()),
  });
}

export function useAddBasketNote() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (text: string) => api.addBasketNote(text),
    onSuccess: () => invalidate(queryKeys.allBasket(), ['notes']),
  });
}

export function useAddVoiceNote() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (audio: UploadFile) => api.addVoiceNote(audio),
    onSuccess: () => invalidate(queryKeys.allBasket(), ['notes']),
  });
}

export function useUpdateBasketItem() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: BasketPatch }) =>
      api.updateBasketItem(id, patch),
    onSuccess: (item) => {
      // Swap the edited item into every cached list straight away, then refresh totals.
      queryClient.setQueriesData<BasketItem[]>({ queryKey: queryKeys.allBasket() }, (items) =>
        items?.map((entry) => (entry.id === item.id ? item : entry)),
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
      void queryClient.invalidateQueries({ queryKey: ['notes'] });
    },
  });
}

export function useDeleteBasketItem() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api.deleteBasketItem(id),
    onSuccess: () => invalidate(queryKeys.allBasket(), queryKeys.allReports(), ['notes']),
  });
}

/**
 * Answers a check-in. The answer shows at once (optimistic update) and is
 * rolled back if the hub says no.
 */
export function useAnswerCheckin(date: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const key = queryKeys.checkins(date);
  return useMutation({
    mutationFn: ({ id, answer }: { id: string; answer: 'yes' | 'no' }) =>
      api.answerCheckin(id, answer),
    onMutate: async ({ id, answer }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<CheckIn[]>(key);
      queryClient.setQueryData<CheckIn[]>(key, (list) =>
        list?.map((checkin) => (checkin.id === id ? { ...checkin, answer } : checkin)),
      );
      return { previous };
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.allCheckins() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.allReports() });
    },
  });
}

export function useSaveRoutine() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: RoutineInput }) =>
      id ? api.updateRoutine(id, input) : api.createRoutine(input),
    onSuccess: () =>
      invalidate(queryKeys.routines(), queryKeys.allCheckins(), queryKeys.allReports()),
  });
}

export function useDeleteRoutine() {
  const api = useApi();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (id: string) => api.deleteRoutine(id),
    onSuccess: () =>
      invalidate(queryKeys.routines(), queryKeys.allCheckins(), queryKeys.allReports()),
  });
}

export function useSaveSleep() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ date, hours }: { date: string; hours: number }) => api.saveSleep(date, hours),
    // Here the report is what shows the new hours, so the sheet does wait for it.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.allReports() }),
  });
}

/** Read the waiting photos now. Each result arrives on its own, through the live connection. */
export function useProcessBasket() {
  const api = useApi();
  return useMutation({ mutationFn: () => api.processBasket() });
}
