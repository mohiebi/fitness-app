import { useInfiniteQuery } from '@tanstack/react-query';
import { getJson } from './api';

export type ChatMessage = {
    id: number;
    from: 'client' | 'coach';
    text: string;
    sent_at: string;
};

const pageSize = 50;

export function useMessages(endpoint: string, enabled = true) {
    const query = useInfiniteQuery({
        queryKey: ['fitnessos', 'chat', endpoint],
        initialPageParam: null as number | null,
        queryFn: ({ pageParam }) =>
            getJson<ChatMessage[]>(
                `${endpoint}?limit=${pageSize}${pageParam === null ? '' : `&before=${pageParam}`}`,
            ),
        getNextPageParam: (page) =>
            page.length === pageSize ? page[0].id : undefined,
        enabled,
        refetchInterval: 5000,
    });
    const messages = [
        ...new Map(
            (query.data?.pages.flat() ?? []).map((message) => [
                message.id,
                message,
            ]),
        ).values(),
    ].sort((a, b) => a.id - b.id);

    return { ...query, messages };
}
