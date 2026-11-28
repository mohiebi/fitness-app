import { useLayoutEffect, useRef } from 'react';
import { Button } from './ui/button';
import { messageTime } from '../lib/format';
import { t } from '../lib/i18n';
import type { useMessages } from '../lib/messages';

export function ChatHistory({
    chat,
    self,
}: {
    chat: ReturnType<typeof useMessages>;
    self: 'coach' | 'client';
}) {
    const scroller = useRef<HTMLDivElement>(null);
    const nearBottom = useRef(true);
    const previous = useRef({ first: 0, last: 0, height: 0 });
    const first = chat.messages[0]?.id ?? 0;
    const lastMessage = chat.messages.at(-1);
    const last = lastMessage?.id ?? 0;

    useLayoutEffect(() => {
        const element = scroller.current;
        if (!element) return;
        const old = previous.current;
        if (old.last === last && old.first !== first && old.first !== 0) {
            element.scrollTop += element.scrollHeight - old.height;
        } else if (
            old.last !== last &&
            (nearBottom.current || lastMessage?.from === self)
        ) {
            element.scrollTop = element.scrollHeight;
        }
        previous.current = { first, last, height: element.scrollHeight };
    }, [first, last, lastMessage?.from, self]);

    return (
        <div
            ref={scroller}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto p-6"
            onScroll={(event) => {
                const element = event.currentTarget;
                nearBottom.current =
                    element.scrollHeight -
                        element.scrollTop -
                        element.clientHeight <
                    120;
            }}
        >
            {chat.hasNextPage && (
                <Button
                    variant="outline"
                    size="sm"
                    disabled={chat.isFetchingNextPage}
                    onClick={() => void chat.fetchNextPage()}
                >
                    {chat.isFetchingNextPage
                        ? t('Loading…')
                        : t('Load older messages')}
                </Button>
            )}
            {chat.error && (
                <div role="alert" className="text-destructive text-sm">
                    <p>{chat.error.message}</p>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void chat.refetch()}
                    >
                        {t('Try again')}
                    </Button>
                </div>
            )}
            {chat.isLoading && (
                <p className="text-muted-foreground text-sm">{t('Loading…')}</p>
            )}
            {chat.messages.map((message) => (
                <div
                    key={message.id}
                    className={`flex ${message.from === self ? 'justify-end' : 'justify-start'}`}
                >
                    <div
                        className={`max-w-md rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${message.from === self ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}
                    >
                        {message.text}
                        <div className="mt-1 text-[10px] opacity-70">
                            {messageTime(message.sent_at)}
                        </div>
                    </div>
                </div>
            ))}
            {!chat.isLoading && !chat.error && chat.messages.length === 0 && (
                <p className="text-muted-foreground text-sm">
                    {t('No messages yet.')}
                </p>
            )}
        </div>
    );
}
