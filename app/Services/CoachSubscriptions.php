<?php

namespace App\Services;

use App\Models\CoachSubscription;
use App\Models\User;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * Coach subscriptions: a free trial, then prepaid periods. Paying extends
 * the subscription from its current end (or from now if it has lapsed).
 */
class CoachSubscriptions
{
    public function for(User $coach): CoachSubscription
    {
        return CoachSubscription::query()->firstOrCreate(['coach_id' => $coach->id], [
            'plan' => config('fitnessos.trial_plan'),
            'trial_ends_at' => now()->addDays((int) config('fitnessos.trial_days')),
        ]);
    }

    public function isActive(User $coach): bool
    {
        return $this->for($coach)->isActive();
    }

    /**
     * How many active trainees the coach's plan allows (null = no limit).
     * A lapsed subscription allows no new trainees.
     */
    public function traineeLimit(User $coach): ?int
    {
        $subscription = $this->for($coach);

        return $subscription->isActive() ? $subscription->maxTrainees() : 0;
    }

    /**
     * Record a paid period for a plan.
     */
    public function extend(User $coach, string $plan, ?int $days = null, ?int $traineeLimit = null): CoachSubscription
    {
        $this->ensurePlan($plan);
        $subscription = $this->for($coach);
        $days ??= (int) config('fitnessos.period_days');
        if ($days < 1 || $days > 365) {
            throw new InvalidArgumentException('A subscription period must be between 1 and 365 days.');
        }

        // Paid time continues from the end of the current paid period; a
        // trial or lapsed subscription starts from now.
        $from = $subscription->paid_until !== null && $subscription->paid_until->isFuture()
            ? $subscription->paid_until
            : now();

        $subscription->fill([
            'plan' => $plan,
            'trainee_limit' => $traineeLimit,
            'paid_until' => $from->copy()->addDays($days),
            'reminded_at' => null,
        ])->save();

        return $subscription;
    }

    /** @return array<string, array{name: string, price: int, max_trainees: int|null}> */
    public function plans(): array
    {
        /** @var array<string, array{name: string, price: int, max_trainees: int|null}> $plans */
        $plans = config('fitnessos.plans');

        return $plans;
    }

    public function ensurePlan(string $plan): void
    {
        if (! array_key_exists($plan, $this->plans())) {
            throw new InvalidArgumentException("Unknown plan {$plan}");
        }
    }

    /** @return array<string, array{name: string, price: int, max_trainees: int|null}> */
    public function purchasePlans(): array
    {
        $price = (int) config('fitnessos.trainee_price');

        return [
            'per_trainee' => ['name' => 'Per trainee', 'price' => $price, 'max_trainees' => 1],
            'bundle_10' => ['name' => '10-trainee bundle', 'price' => 8 * $price, 'max_trainees' => 10],
        ];
    }

    /** @return array{plan: string, quantity: int, trainee_limit: int, unit_price: int, amount: int, period_days: int} */
    public function quote(User $coach, string $plan, int $quantity = 1): array
    {
        if (! array_key_exists($plan, $this->purchasePlans()) || $quantity < 1 || $quantity > 1000 || ($plan === 'bundle_10' && $quantity !== 1)) {
            throw ValidationException::withMessages(['plan' => __('Choose a valid trainee capacity.')]);
        }
        $unitPrice = (int) config('fitnessos.trainee_price');
        if ($unitPrice < 1) {
            throw ValidationException::withMessages(['plan' => __('Payment pricing is not configured. Please contact support.')]);
        }
        $limit = $plan === 'bundle_10' ? 10 : $quantity;
        $this->ensureCapacityPurchase($coach, $limit);

        return ['plan' => $plan, 'quantity' => $quantity, 'trainee_limit' => $limit, 'unit_price' => $unitPrice,
            'amount' => $unitPrice * ($plan === 'bundle_10' ? 8 : $quantity), 'period_days' => (int) config('fitnessos.period_days')];
    }

    public function ensureCapacityPurchase(User $coach, int $limit): void
    {
        $active = User::query()->where('role', 'client')->where('coach_id', $coach->id)->count();
        if ($limit < $active) {
            throw ValidationException::withMessages(['quantity' => __('Choose capacity for at least your current active trainees.')]);
        }
        $subscription = $this->for($coach);
        if (! $subscription->onTrial() && $subscription->isActive() && $subscription->maxTrainees() !== $limit) {
            throw ValidationException::withMessages(['quantity' => __('You can renew your current capacity now. To change capacity before this paid period ends, contact support.')]);
        }
    }
}
