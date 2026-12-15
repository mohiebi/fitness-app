import { createFileRoute, redirect } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@fitnessos/components/app-shell';
import { Card } from '@fitnessos/components/ui/card';
import { Button } from '@fitnessos/components/ui/button';
import { Badge } from '@fitnessos/components/ui/badge';
import { Label } from '@fitnessos/components/ui/label';
import { Textarea } from '@fitnessos/components/ui/textarea';
import { currentRole } from '@fitnessos/lib/auth';
import { getJson, postJson } from '@fitnessos/lib/api';
import {
    type BillingPayment,
    paymentStatusLabels,
} from '@fitnessos/lib/billing';
import { formatDate, formatNumber, formatToman } from '@fitnessos/lib/format';
import { t } from '@fitnessos/lib/i18n';

export const Route = createFileRoute('/dashboard/payments')({
    beforeLoad: () => {
        if (currentRole() !== 'admin')
            throw redirect({ to: '/dashboard/billing' });
    },
    component: PaymentReviews,
});

type ReviewPayment = BillingPayment & {
    coach: { name: string; email: string };
    telegram_receipt: boolean;
};
type ReviewPage = {
    data: ReviewPayment[];
    meta: { current_page: number; last_page: number; total: number };
};

function PaymentReviews() {
    const queryClient = useQueryClient();
    const [status, setStatus] = useState('submitted');
    const [page, setPage] = useState(1);
    const [notes, setNotes] = useState<Record<number, string>>({});
    const [busy, setBusy] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const query = useQuery({
        queryKey: ['fitnessos', 'payment-reviews', status, page],
        queryFn: () =>
            getJson<ReviewPage>(
                '/fitnessos/billing/reviews?status=' + status + '&page=' + page,
            ),
        refetchInterval: 10_000,
    });

    const review = async (
        payment: ReviewPayment,
        decision: 'approve' | 'reject',
    ) => {
        if (busy !== null) return;
        setError(null);
        const note = notes[payment.id]?.trim() ?? '';
        if (decision === 'reject' && !note) {
            setError(t('Add a reason before rejecting a receipt.'));
            return;
        }
        if (
            decision === 'approve' &&
            !window.confirm(
                t(
                    'Confirm you checked the transfer and received the exact payment amount.',
                ),
            )
        )
            return;
        setBusy(payment.id);
        try {
            await postJson('/fitnessos/billing/reviews/' + payment.id, {
                decision,
                note: note || null,
            });
            await queryClient.invalidateQueries({ queryKey: ['fitnessos'] });
        } catch (cause) {
            setError(
                cause instanceof Error
                    ? cause.message
                    : t('The request failed.'),
            );
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="flex max-w-5xl flex-col gap-5">
            <PageHeader
                title={t('Payment reviews')}
                description={t(
                    'Check card-to-card transfers before activating coach capacity.',
                )}
            />
            <div className="flex flex-wrap items-center gap-3">
                <Label htmlFor="review-status">{t('Status')}</Label>
                <select
                    id="review-status"
                    value={status}
                    onChange={(event) => {
                        setStatus(event.target.value);
                        setPage(1);
                    }}
                    className="border-border bg-background rounded-lg border p-2"
                >
                    {(['submitted', 'paid', 'rejected'] as const).map(
                        (value) => (
                            <option key={value} value={value}>
                                {t(paymentStatusLabels[value])}
                            </option>
                        ),
                    )}
                </select>
                {query.data && (
                    <span className="text-muted-foreground text-sm">
                        {t(':count payments', {
                            count: formatNumber(query.data.meta.total),
                        })}
                    </span>
                )}
            </div>
            {error && (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            )}
            {query.error && (
                <div role="alert">
                    <p>{query.error.message}</p>
                    <Button onClick={() => void query.refetch()}>
                        {t('Try again')}
                    </Button>
                </div>
            )}
            {query.isLoading && <p>{t('Loading…')}</p>}
            {query.data?.data.length === 0 && (
                <Card className="text-muted-foreground p-6">
                    {t('No payments in this queue.')}
                </Card>
            )}
            {query.data?.data.map((payment) => (
                <Card key={payment.id} className="flex flex-col gap-4 p-6">
                    <div className="flex flex-wrap justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-semibold">
                                {payment.coach.name}
                            </h2>
                            <p
                                dir="ltr"
                                className="text-muted-foreground text-start text-sm"
                            >
                                {payment.coach.email}
                            </p>
                        </div>
                        <div>
                            <strong>{formatToman(payment.amount)}</strong>
                            <p className="text-muted-foreground text-sm">
                                {payment.trainee_limit === null
                                    ? t('Legacy subscription')
                                    : t(':count trainee slots', {
                                          count: formatNumber(
                                              payment.trainee_limit,
                                          ),
                                      })}
                            </p>
                        </div>
                        <Badge variant="secondary">
                            {t(paymentStatusLabels[payment.status])}
                        </Badge>
                    </div>
                    <p dir="ltr" className="font-mono text-sm">
                        {payment.reference}
                    </p>
                    {payment.submitted_at && (
                        <p className="text-muted-foreground text-sm">
                            {formatDate(payment.submitted_at)}
                        </p>
                    )}
                    {payment.receipt_url ? (
                        <a
                            className="text-primary self-start underline"
                            href={payment.receipt_url}
                        >
                            {t('Download receipt')}
                        </a>
                    ) : (
                        payment.telegram_receipt && (
                            <p className="text-muted-foreground text-sm">
                                {t(
                                    'Receipt submitted through Telegram. Check it in the admin Telegram chat.',
                                )}
                            </p>
                        )
                    )}
                    {payment.status === 'submitted' ? (
                        <>
                            <div className="grid gap-2">
                                <Label htmlFor={'review-note-' + payment.id}>
                                    {t('Review note')}
                                </Label>
                                <Textarea
                                    id={'review-note-' + payment.id}
                                    value={notes[payment.id] ?? ''}
                                    maxLength={1000}
                                    disabled={busy !== null}
                                    onChange={(event) =>
                                        setNotes({
                                            ...notes,
                                            [payment.id]: event.target.value,
                                        })
                                    }
                                />
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    disabled={busy !== null}
                                    onClick={() =>
                                        void review(payment, 'approve')
                                    }
                                >
                                    {t('Approve payment')}
                                </Button>
                                <Button
                                    variant="outline"
                                    disabled={busy !== null}
                                    onClick={() =>
                                        void review(payment, 'reject')
                                    }
                                >
                                    {t('Reject payment')}
                                </Button>
                            </div>
                        </>
                    ) : (
                        payment.review_note && (
                            <p className="text-muted-foreground text-sm">
                                {payment.review_note}
                            </p>
                        )
                    )}
                </Card>
            ))}
            {query.data && query.data.meta.last_page > 1 && (
                <div className="flex items-center gap-3">
                    <Button
                        variant="outline"
                        disabled={page <= 1}
                        onClick={() => setPage(page - 1)}
                    >
                        {t('Previous')}
                    </Button>
                    <span>
                        {formatNumber(page)} /{' '}
                        {formatNumber(query.data.meta.last_page)}
                    </span>
                    <Button
                        variant="outline"
                        disabled={page >= query.data.meta.last_page}
                        onClick={() => setPage(page + 1)}
                    >
                        {t('Next')}
                    </Button>
                </div>
            )}
        </div>
    );
}
