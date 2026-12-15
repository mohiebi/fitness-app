import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@fitnessos/components/app-shell';
import { Badge } from '@fitnessos/components/ui/badge';
import { Button } from '@fitnessos/components/ui/button';
import { Card } from '@fitnessos/components/ui/card';
import { Input } from '@fitnessos/components/ui/input';
import { Label } from '@fitnessos/components/ui/label';
import { getJson, postForm, postJson } from '@fitnessos/lib/api';
import {
    type Billing,
    paymentStatusLabels,
    daysLeft,
} from '@fitnessos/lib/billing';
import { formatDate, formatNumber, formatToman } from '@fitnessos/lib/format';
import { t } from '@fitnessos/lib/i18n';
import { cn } from '@fitnessos/lib/utils';

export const Route = createFileRoute('/dashboard/billing')({
    component: BillingPage,
});

function BillingPage() {
    const queryClient = useQueryClient();
    const query = useQuery({
        queryKey: ['fitnessos', 'billing'],
        queryFn: () => getJson<Billing>('/fitnessos/billing'),
        refetchInterval: (state) =>
            state.state.data?.open_payment ? 5000 : false,
    });
    const [chosenPlan, setPlan] = useState<'per_trainee' | 'bundle_10' | null>(
        null,
    );
    const [quantity, setQuantity] = useState('');
    const [receipt, setReceipt] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const refresh = () =>
        queryClient.invalidateQueries({ queryKey: ['fitnessos'] });
    const action = async (work: () => Promise<unknown>) => {
        if (busy) return;
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            await work();
            await refresh();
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

    if (query.isLoading)
        return <p className="text-muted-foreground">{t('Loading…')}</p>;
    if (!query.data)
        return (
            <div role="alert">
                <p>{query.error?.message ?? t('The request failed.')}</p>
                <Button onClick={() => void query.refetch()}>
                    {t('Try again')}
                </Button>
            </div>
        );

    const data = query.data;
    const subscription = data.subscription;
    const plan =
        chosenPlan ??
        (subscription.active &&
        !subscription.on_trial &&
        subscription.max_trainees === 10
            ? 'bundle_10'
            : 'per_trainee');
    const defaultCount = Math.max(
        1,
        data.active_trainees,
        subscription.active && !subscription.on_trial
            ? (subscription.max_trainees ?? 1)
            : 1,
    );
    const count = quantity === '' ? defaultCount : Number(quantity);
    const validCount = Number.isInteger(count) && count >= 1 && count <= 1000;
    const capacity = plan === 'bundle_10' ? 10 : count;
    const amount = data.unit_price * (plan === 'bundle_10' ? 8 : count);
    const capacityChange =
        subscription.active &&
        !subscription.on_trial &&
        subscription.max_trainees !== capacity;
    const tooSmall = capacity < data.active_trainees;
    const open = data.open_payment;

    return (
        <div className="flex max-w-5xl flex-col gap-5">
            <PageHeader
                title={t('Subscription')}
                description={t(
                    'Pay for trainee capacity with a card-to-card transfer. No automatic renewal.',
                )}
            />
            <Card className="flex flex-wrap items-center justify-between gap-5 p-6">
                <div>
                    <Badge variant="secondary">
                        {!subscription.active
                            ? t('Ended')
                            : subscription.on_trial
                              ? t('Free trial')
                              : t('Active')}
                    </Badge>
                    <h2 className="mt-3 text-xl font-semibold">
                        {t('Active trainees')}:{' '}
                        {formatNumber(data.active_trainees)} /{' '}
                        {subscription.max_trainees === null
                            ? t('Unlimited trainees')
                            : formatNumber(subscription.max_trainees)}
                    </h2>
                    {subscription.ends_at && (
                        <p className="text-muted-foreground mt-2 text-sm">
                            {t('Until :date', {
                                date: formatDate(subscription.ends_at),
                            })}{' '}
                            ·{' '}
                            {t(':days days left', {
                                days: formatNumber(
                                    daysLeft(subscription.ends_at),
                                ),
                            })}
                        </p>
                    )}
                </div>
                <p className="text-muted-foreground max-w-sm text-sm">
                    {t(
                        'Ending a coaching relationship frees a trainee slot. Your existing trainees remain accessible if your subscription expires.',
                    )}
                </p>
            </Card>
            {query.error && (
                <p role="alert" className="text-destructive">
                    {query.error.message}
                </p>
            )}
            {error && (
                <p role="alert" className="text-destructive">
                    {error}
                </p>
            )}
            {notice && (
                <p role="status" className="text-primary">
                    {notice}
                </p>
            )}

            {open ? (
                <Card className="border-primary/40 flex flex-col gap-4 p-6">
                    <h2 className="text-lg font-semibold">
                        {t('Payment in progress')}
                    </h2>
                    <div className="flex flex-wrap items-center gap-3">
                        <Badge>{t(paymentStatusLabels[open.status])}</Badge>
                        <strong>{formatToman(open.amount)}</strong>
                        {open.trainee_limit !== null && (
                            <span>
                                {t(':count trainee slots', {
                                    count: formatNumber(open.trainee_limit),
                                })}
                            </span>
                        )}
                        <span dir="ltr" className="font-mono text-sm">
                            {open.reference}
                        </span>
                    </div>
                    <p className="text-muted-foreground text-sm">
                        {t(
                            'Capacity is activated only after an administrator checks and approves your transfer receipt.',
                        )}
                    </p>
                    {open.status === 'pending' && (
                        <>
                            {data.payment_card ? (
                                <div className="bg-secondary rounded-xl p-4">
                                    <p className="text-sm">
                                        {t(
                                            'Transfer the exact amount to this card',
                                        )}
                                        :
                                    </p>
                                    <p
                                        dir="ltr"
                                        className="my-2 text-start font-mono text-xl"
                                    >
                                        {data.payment_card.number}
                                    </p>
                                    <p>{data.payment_card.holder}</p>
                                </div>
                            ) : (
                                <p>
                                    {t(
                                        'Card-to-card payment is not configured. Please contact support.',
                                    )}
                                </p>
                            )}
                            <div className="grid gap-2">
                                <Label htmlFor="payment-receipt">
                                    {t('Transfer receipt')}
                                </Label>
                                <Input
                                    key={open.id}
                                    id="payment-receipt"
                                    type="file"
                                    accept="image/jpeg,image/png,application/pdf"
                                    disabled={busy}
                                    onChange={(event) =>
                                        setReceipt(
                                            event.target.files?.[0] ?? null,
                                        )
                                    }
                                />
                                <p className="text-muted-foreground text-xs">
                                    {t(
                                        'JPEG, PNG or PDF, up to 5 MB. Receipts are private.',
                                    )}
                                </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    disabled={busy || !receipt}
                                    onClick={() =>
                                        void action(async () => {
                                            if (!receipt) return;
                                            const form = new FormData();
                                            form.set('receipt', receipt);
                                            await postForm(
                                                '/fitnessos/billing/payments/' +
                                                    open.id +
                                                    '/receipt',
                                                form,
                                            );
                                            setReceipt(null);
                                            setNotice(
                                                t(
                                                    'Receipt submitted for review.',
                                                ),
                                            );
                                        })
                                    }
                                >
                                    {busy
                                        ? t('Submitting…')
                                        : t('Submit receipt')}
                                </Button>
                                <Button
                                    variant="outline"
                                    disabled={busy}
                                    onClick={() =>
                                        void action(() =>
                                            postJson(
                                                '/fitnessos/billing/payments/' +
                                                    open.id +
                                                    '/cancel',
                                            ),
                                        )
                                    }
                                >
                                    {t('Cancel payment')}
                                </Button>
                            </div>
                            {open.telegram_url && (
                                <a
                                    className="text-primary text-sm underline"
                                    href={open.telegram_url}
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    {t(
                                        'Send the receipt through Telegram instead',
                                    )}
                                </a>
                            )}
                        </>
                    )}
                    {open.status === 'submitted' && (
                        <p role="status">
                            {t(
                                'Your receipt is under review. This page updates automatically.',
                            )}
                        </p>
                    )}
                    {open.receipt_url && (
                        <a
                            className="text-primary text-sm underline"
                            href={open.receipt_url}
                        >
                            {t('Download receipt')}
                        </a>
                    )}
                </Card>
            ) : (
                <Card className="flex flex-col gap-5 p-6">
                    <div>
                        <h2 className="text-lg font-semibold">
                            {t('Choose trainee capacity')}
                        </h2>
                        <p className="text-muted-foreground mt-1 text-sm">
                            {t('Each purchase covers :days days.', {
                                days: formatNumber(data.period_days),
                            })}
                        </p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                        {data.plans.map((offer) => (
                            <label
                                key={offer.key}
                                className={cn(
                                    'border-border flex cursor-pointer gap-3 rounded-xl border p-5',
                                    plan === offer.key &&
                                        'border-primary bg-primary/5',
                                )}
                            >
                                <input
                                    type="radio"
                                    name="capacity-plan"
                                    value={offer.key}
                                    checked={plan === offer.key}
                                    onChange={() =>
                                        setPlan(
                                            offer.key as
                                                | 'per_trainee'
                                                | 'bundle_10',
                                        )
                                    }
                                />
                                <div>
                                    <h3 className="font-semibold">
                                        {t(offer.name)}
                                    </h3>
                                    <p className="mt-2 text-xl font-bold">
                                        {formatToman(offer.price)}
                                    </p>
                                    <p className="text-muted-foreground mt-1 text-sm">
                                        {offer.key === 'bundle_10'
                                            ? t(
                                                  '10 trainee slots for the price of 8. Save 20%.',
                                              )
                                            : t(
                                                  'For each trainee slot per billing period.',
                                              )}
                                    </p>
                                </div>
                            </label>
                        ))}
                    </div>
                    {plan === 'per_trainee' && (
                        <div className="grid max-w-xs gap-2">
                            <Label htmlFor="trainee-capacity">
                                {t('Number of trainee slots')}
                            </Label>
                            <Input
                                id="trainee-capacity"
                                type="number"
                                min={Math.max(1, data.active_trainees)}
                                max={1000}
                                value={
                                    quantity === '' ? defaultCount : quantity
                                }
                                onChange={(event) =>
                                    setQuantity(event.target.value)
                                }
                            />
                        </div>
                    )}
                    <div className="bg-secondary flex flex-wrap justify-between gap-3 rounded-xl p-4">
                        <span>
                            {t('Total for :days days', {
                                days: formatNumber(data.period_days),
                            })}
                        </span>
                        <strong>
                            {validCount || plan === 'bundle_10'
                                ? formatToman(amount)
                                : '—'}
                        </strong>
                    </div>
                    {tooSmall && (
                        <p role="alert" className="text-destructive">
                            {t(
                                'Choose capacity for at least your current active trainees.',
                            )}
                        </p>
                    )}
                    {capacityChange && (
                        <p
                            role="status"
                            className="text-muted-foreground text-sm"
                        >
                            {t(
                                'You can renew your current capacity now. To change capacity before this paid period ends, contact support.',
                            )}
                        </p>
                    )}
                    {!capacityChange &&
                        subscription.active &&
                        !subscription.on_trial && (
                            <p className="text-muted-foreground text-sm">
                                {t(
                                    'Renewing the same capacity adds a full period after your current paid period ends.',
                                )}
                            </p>
                        )}
                    {!data.card_transfer_enabled && (
                        <p role="status">
                            {t(
                                'Card-to-card payment is not configured. Please contact support.',
                            )}
                        </p>
                    )}
                    <Button
                        className="self-start"
                        disabled={
                            busy ||
                            !data.card_transfer_enabled ||
                            tooSmall ||
                            capacityChange ||
                            (plan === 'per_trainee' && !validCount)
                        }
                        onClick={() =>
                            void action(() =>
                                postJson('/fitnessos/billing/payments', {
                                    plan,
                                    quantity: plan === 'bundle_10' ? 1 : count,
                                    method: 'card_transfer',
                                }),
                            )
                        }
                    >
                        {busy ? t('Loading…') : t('Get transfer details')}
                    </Button>
                </Card>
            )}

            <Card className="p-6">
                <h2 className="mb-4 text-lg font-semibold">
                    {t('Payment history')}
                </h2>
                {data.payments.length === 0 ? (
                    <p className="text-muted-foreground">
                        {t('No payments yet.')}
                    </p>
                ) : (
                    <ul className="divide-border divide-y">
                        {data.payments.map((payment) => (
                            <li
                                key={payment.id}
                                className="flex flex-col gap-2 py-4"
                            >
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <span
                                        dir="ltr"
                                        className="font-mono text-sm"
                                    >
                                        {payment.reference}
                                    </span>
                                    <span>
                                        {payment.created_at
                                            ? formatDate(payment.created_at)
                                            : '—'}
                                    </span>
                                    {payment.trainee_limit !== null && (
                                        <span>
                                            {t(':count trainee slots', {
                                                count: formatNumber(
                                                    payment.trainee_limit,
                                                ),
                                            })}
                                        </span>
                                    )}
                                    <strong>
                                        {formatToman(payment.amount)}
                                    </strong>
                                    <Badge variant="secondary">
                                        {t(paymentStatusLabels[payment.status])}
                                    </Badge>
                                </div>
                                {payment.review_note && (
                                    <p className="text-muted-foreground text-sm">
                                        {t('Review note')}:{' '}
                                        {payment.review_note}
                                    </p>
                                )}
                                {payment.receipt_url && (
                                    <a
                                        className="text-primary self-start text-sm underline"
                                        href={payment.receipt_url}
                                    >
                                        {t('Download receipt')}
                                    </a>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </Card>
        </div>
    );
}
