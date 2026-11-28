import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@fitnessos/components/app-shell';
import { Card } from '@fitnessos/components/ui/card';
import { ChatHistory } from '@fitnessos/components/chat-history';
import { Button } from '@fitnessos/components/ui/button';
import { Input } from '@fitnessos/components/ui/input';
import {
    Avatar,
    AvatarFallback,
    AvatarImage,
} from '@fitnessos/components/ui/avatar';
import { Send } from 'lucide-react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { postJson } from '@fitnessos/lib/api';
import { useMessages } from '@fitnessos/lib/messages';
import { t } from '@fitnessos/lib/i18n';
import { initials } from '@fitnessos/lib/marketplace';
import { NoCoachCard, useMyCoaching } from '@fitnessos/components/no-coach';

export const Route = createFileRoute('/app/messages')({
    component: ClientMessages,
});

function ClientMessages() {
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const queryClient = useQueryClient();
    const { data: coaching, isLoading: loadingCoach } = useMyCoaching();
    const coach = coaching?.active?.coach;
    const chat = useMessages('/fitnessos/messages', Boolean(coach));
    const send = async () => {
        if (busy || !draft.trim()) return;
        setBusy(true);
        setError(null);
        try {
            await postJson('/fitnessos/messages', { body: draft.trim() });
            setDraft('');
            await queryClient.invalidateQueries({
                queryKey: ['fitnessos'],
            });
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : t('The request failed.'),
            );
        } finally {
            setBusy(false);
        }
    };
    if (!loadingCoach && !coach) {
        return (
            <div>
                <PageHeader title={t('Chat with your coach')} />
                <NoCoachCard pendingCoachName={coaching?.pending?.coach.name} />
            </div>
        );
    }

    return (
        <div>
            <PageHeader title={t('Chat with your coach')} />
            <Card className="flex h-[calc(100vh-14rem)] flex-col overflow-hidden">
                <div className="border-border/60 flex items-center gap-3 border-b p-4">
                    <Avatar>
                        {coach?.avatar_url && (
                            <AvatarImage
                                src={coach.avatar_url}
                                alt=""
                                className="object-cover"
                            />
                        )}
                        <AvatarFallback>
                            {coach ? initials(coach.name) : ''}
                        </AvatarFallback>
                    </Avatar>
                    <div>
                        <div className="font-semibold">
                            {coach?.name ?? t('Your coach')}
                        </div>
                        <div className="text-muted-foreground text-xs">
                            {t('Only you and your coach can read this chat.')}
                        </div>
                    </div>
                </div>
                <ChatHistory chat={chat} self="client" />
                <div className="border-border/60 border-t p-4">
                    {error && (
                        <p
                            role="alert"
                            className="text-destructive mb-2 text-sm"
                        >
                            {error}
                        </p>
                    )}
                    <div className="flex items-end gap-2">
                        <Input
                            placeholder={t('Message your coach…')}
                            aria-label={t('Message your coach…')}
                            value={draft}
                            disabled={busy}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') void send();
                            }}
                            className="bg-background/70 flex-1 rounded-full"
                        />
                        <Button
                            size="icon"
                            aria-label={t('Send')}
                            disabled={busy || !draft.trim()}
                            onClick={send}
                        >
                            <Send className="h-4 w-4 rtl:-scale-x-100" />
                        </Button>
                    </div>
                </div>
            </Card>
        </div>
    );
}
