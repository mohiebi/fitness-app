<?php

namespace App\Services\Payments;

use App\Models\SubscriptionPayment;
use App\Models\User;
use App\Services\CoachSubscriptions;
use App\Services\Notifier;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * Coach payments for subscription periods. Amounts always come from the
 * plan config at the time the payment starts, never from the client.
 */
class SubscriptionPayments
{
    public function __construct(
        private CoachSubscriptions $subscriptions,
        private Notifier $notifier,
    ) {}

    /**
     * Start (or reuse) an open card-transfer order for trainee capacity.
     */
    public function start(User $coach, string $plan, int $quantity = 1, string $method = SubscriptionPayment::TELEGRAM): SubscriptionPayment
    {
        return DB::transaction(function () use ($coach, $plan, $quantity, $method): SubscriptionPayment {
            User::query()->whereKey($coach->id)->lockForUpdate()->firstOrFail();
            $quote = $this->subscriptions->quote($coach, $plan, $quantity);
            $open = SubscriptionPayment::query()->where('coach_id', $coach->id)
                ->whereIn('status', [SubscriptionPayment::PENDING, SubscriptionPayment::SUBMITTED])->latest('id')->first();
            if ($open !== null) {
                if ($open->plan === $plan && $open->quantity === $quantity && $open->amount === $quote['amount']) {
                    return $open;
                }
                throw ValidationException::withMessages(['plan' => __('Finish or cancel your existing payment before starting another.')]);
            }

            return SubscriptionPayment::create([...$quote, 'coach_id' => $coach->id,
                'status' => SubscriptionPayment::PENDING, 'method' => $method, 'reference' => $this->newReference()]);
        });
    }

    /**
     * Record a payment made outside the bot and activate it right away.
     */
    public function recordManual(User $coach, string $plan, ?int $days = null, string $reviewer = 'cli', int $quantity = 1): SubscriptionPayment
    {
        $this->subscriptions->ensurePlan($plan);
        $days ??= (int) config('fitnessos.period_days');
        if ($days < 1 || $days > 365) {
            throw ValidationException::withMessages(['days' => __('Choose a period between 1 and 365 days.')]);
        }

        return DB::transaction(function () use ($coach, $plan, $days, $reviewer, $quantity): SubscriptionPayment {
            User::query()->whereKey($coach->id)->lockForUpdate()->firstOrFail();
            $quote = array_key_exists($plan, $this->subscriptions->purchasePlans())
                ? $this->subscriptions->quote($coach, $plan, $quantity)
                : ['plan' => $plan, 'amount' => $this->subscriptions->plans()[$plan]['price']];
            $payment = SubscriptionPayment::create([
                ...$quote,
                'coach_id' => $coach->id,
                'period_days' => $days,
                'status' => SubscriptionPayment::SUBMITTED,
                'method' => SubscriptionPayment::MANUAL,
                'reference' => $this->newReference(),
            ]);
            $this->approve($payment, $reviewer);

            return $payment->refresh();
        });
    }

    public function attachReceipt(SubscriptionPayment $payment, string $chatId, string $fileId): bool
    {
        return DB::transaction(function () use ($payment, $chatId, $fileId): bool {
            $locked = SubscriptionPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== SubscriptionPayment::PENDING) {
                return false;
            }
            $locked->fill(['telegram_chat_id' => $chatId, 'receipt_file_id' => $fileId,
                'status' => SubscriptionPayment::SUBMITTED, 'submitted_at' => now()])->save();
            $payment->refresh();

            return true;
        });
    }

    public function uploadReceipt(SubscriptionPayment $payment, UploadedFile $file): void
    {
        $path = $file->store('billing-receipts/'.$payment->id, 'local');
        if ($path === false) {
            throw ValidationException::withMessages(['receipt' => __('The receipt could not be saved. Please try again.')]);
        }
        try {
            DB::transaction(function () use ($payment, $file, $path): void {
                $locked = SubscriptionPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
                if ($locked->status !== SubscriptionPayment::PENDING) {
                    throw ValidationException::withMessages(['receipt' => __('This payment is no longer waiting for a receipt.')]);
                }
                $locked->fill(['receipt_path' => $path, 'receipt_original_name' => $file->getClientOriginalName(),
                    'status' => SubscriptionPayment::SUBMITTED, 'submitted_at' => now()])->save();
                $payment->refresh();
            });
        } catch (Throwable $error) {
            Storage::disk('local')->delete($path);
            throw $error;
        }
    }

    /**
     * Mark the payment paid and extend the subscription. Returns false if
     * the payment was already handled, so a double tap can't pay twice.
     */
    public function approve(SubscriptionPayment $payment, string $reviewer, ?string $note = null): bool
    {
        $approved = DB::transaction(function () use ($payment, $reviewer, $note): bool {
            User::query()->whereKey($payment->coach_id)->lockForUpdate()->firstOrFail();
            $locked = SubscriptionPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if (! $locked->isOpen()) {
                $payment->refresh();

                return false;
            }

            if ($locked->trainee_limit !== null) {
                $this->subscriptions->ensureCapacityPurchase($locked->coach, $locked->trainee_limit);
            }
            $this->subscriptions->extend($locked->coach, $locked->plan, $locked->period_days, $locked->trainee_limit);
            $locked->fill(['status' => SubscriptionPayment::PAID, 'paid_at' => now(), 'reviewed_by' => $reviewer, 'review_note' => $note])->save();
            $payment->refresh();

            return true;
        });

        if ($approved) {
            DB::afterCommit(fn () => $this->notifier->paymentConfirmed($payment));
        }

        return $approved;
    }

    public function reject(SubscriptionPayment $payment, string $reviewer, ?string $note = null): bool
    {
        $rejected = DB::transaction(function () use ($payment, $reviewer, $note): bool {
            $locked = SubscriptionPayment::query()->whereKey($payment->id)->lockForUpdate()->firstOrFail();
            if (! $locked->isOpen()) {
                $payment->refresh();

                return false;
            }

            $locked->fill(['status' => SubscriptionPayment::REJECTED, 'rejected_at' => now(), 'reviewed_by' => $reviewer, 'review_note' => $note])->save();
            $payment->refresh();

            return true;
        });

        if ($rejected) {
            DB::afterCommit(fn () => $this->notifier->paymentRejected($payment));
        }

        return $rejected;
    }

    public function cancel(SubscriptionPayment $payment): bool
    {
        $changed = SubscriptionPayment::query()->whereKey($payment->id)->where('status', SubscriptionPayment::PENDING)
            ->update(['status' => SubscriptionPayment::CANCELED, 'updated_at' => now()]);
        $payment->refresh();

        return $changed === 1;
    }

    /**
     * Deep link that opens the bot with this payment's reference.
     */
    public function telegramLink(SubscriptionPayment $payment): ?string
    {
        $username = config('fitnessos.telegram.bot_username');

        return is_string($username) && $username !== ''
            ? 'https://t.me/'.ltrim($username, '@').'?start=pay_'.$payment->reference
            : null;
    }

    private function newReference(): string
    {
        do {
            $reference = 'FOS'.Str::upper(Str::random(16));
        } while (SubscriptionPayment::query()->where('reference', $reference)->exists());

        return $reference;
    }
}
