<?php

namespace App\Http\Controllers;

use App\Models\SubscriptionPayment;
use App\Services\CoachSubscriptions;
use App\Services\Payments\SubscriptionPayments;
use App\Services\Telegram\TelegramClient;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Coach billing: current capacity, purchase options and private transfer receipts.
 */
class BillingController extends Controller
{
    public function __construct(
        private CoachSubscriptions $subscriptions,
        private SubscriptionPayments $payments,
        private TelegramClient $telegram,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $coach = $request->user();
        $payments = SubscriptionPayment::query()->where('coach_id', $coach->id)->latest('id')->limit(50)->get();
        $open = SubscriptionPayment::query()->where('coach_id', $coach->id)
            ->whereIn('status', [SubscriptionPayment::PENDING, SubscriptionPayment::SUBMITTED])->latest('id')->first();

        return response()->json([
            'subscription' => $this->subscriptions->for($coach)->toSummaryArray(),
            'active_trainees' => $coach->coachProfile?->activeClientCount() ?? 0,
            'plans' => collect($this->subscriptions->purchasePlans())
                ->map(fn (array $plan, string $key) => ['key' => $key, ...$plan])
                ->values(),
            'period_days' => (int) config('fitnessos.period_days'),
            'unit_price' => (int) config('fitnessos.trainee_price'),
            'card_transfer_enabled' => $this->cardReady(),
            'payment_card' => $this->cardReady() ? ['number' => config('fitnessos.payment_card.number'), 'holder' => config('fitnessos.payment_card.holder')] : null,
            'telegram_enabled' => $this->telegramReady(),
            'open_payment' => $open ? [...$open->toSummaryArray(), 'telegram_url' => $this->telegramReady() ? $this->payments->telegramLink($open) : null] : null,
            'payments' => $payments->map(fn (SubscriptionPayment $payment) => $payment->toSummaryArray()),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'plan' => ['required', Rule::in(array_keys($this->subscriptions->purchasePlans()))],
            'quantity' => ['nullable', 'integer', 'between:1,1000'],
            'method' => ['nullable', Rule::in([SubscriptionPayment::CARD_TRANSFER, SubscriptionPayment::TELEGRAM])],
        ]);

        $method = $data['method'] ?? SubscriptionPayment::CARD_TRANSFER;
        abort_unless($this->cardReady() && ($method !== SubscriptionPayment::TELEGRAM || $this->telegramReady()), 503, __('Online payment is not available yet. Please contact support to renew.'));

        $payment = $this->payments->start($request->user(), $data['plan'], (int) ($data['quantity'] ?? 1), $method);

        return response()->json([...$payment->toSummaryArray(), 'telegram_url' => $this->telegramReady() ? $this->payments->telegramLink($payment) : null], 201);
    }

    public function cancel(Request $request, SubscriptionPayment $payment): JsonResponse
    {
        abort_unless($payment->coach_id === $request->user()->id, 404);
        abort_unless($this->payments->cancel($payment), 422, __('Only payments waiting for a receipt can be canceled.'));

        return response()->json(['message' => __('Payment canceled.')]);
    }

    public function upload(Request $request, SubscriptionPayment $payment): JsonResponse
    {
        abort_unless($payment->coach_id === $request->user()->id, 404);
        $request->validate(['receipt' => ['required', 'file', 'mimetypes:image/jpeg,image/png,application/pdf', 'max:5120']]);
        $this->payments->uploadReceipt($payment, $request->file('receipt'));

        return response()->json(['message' => __('Receipt submitted for review.'), 'payment' => $payment->toSummaryArray()]);
    }

    public function receipt(Request $request, SubscriptionPayment $payment): StreamedResponse
    {
        abort_unless($payment->coach_id === $request->user()->id || $request->user()->role === 'admin', 404);
        abort_unless($payment->receipt_path !== null && Storage::disk('local')->exists($payment->receipt_path), 404);

        return Storage::disk('local')->download($payment->receipt_path, 'receipt-'.$payment->reference.'.'.pathinfo($payment->receipt_path, PATHINFO_EXTENSION),
            ['X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store']);
    }

    private function cardReady(): bool
    {
        return (int) config('fitnessos.trainee_price') > 0 && (string) config('fitnessos.payment_card.number') !== ''
            && (string) config('fitnessos.payment_card.holder') !== '';
    }

    private function telegramReady(): bool
    {
        return $this->cardReady() && $this->telegram->enabled()
            && (string) config('fitnessos.telegram.bot_username') !== ''
            && (string) config('fitnessos.telegram.admin_chat_id') !== '';
    }
}
