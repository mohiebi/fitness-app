<?php

namespace App\Http\Controllers;

use App\Models\SubscriptionPayment;
use App\Services\Payments\SubscriptionPayments;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PaymentReviewController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate(['status' => ['nullable', Rule::in(['submitted', 'paid', 'rejected'])]]);
        $payments = SubscriptionPayment::query()->where('status', $data['status'] ?? SubscriptionPayment::SUBMITTED)
            ->with('coach')->orderBy('id')->paginate(25);

        return response()->json(['data' => $payments->getCollection()->map(fn (SubscriptionPayment $payment) => [
            ...$payment->toSummaryArray(), 'coach' => ['name' => $payment->coach->name, 'email' => $payment->coach->email],
            'telegram_receipt' => $payment->receipt_file_id !== null,
        ]), 'meta' => ['current_page' => $payments->currentPage(), 'last_page' => $payments->lastPage(), 'total' => $payments->total()]]);
    }

    public function review(Request $request, SubscriptionPayment $payment, SubscriptionPayments $payments): JsonResponse
    {
        $data = $request->validate(['decision' => ['required', Rule::in(['approve', 'reject'])],
            'note' => ['nullable', 'required_if:decision,reject', 'string', 'max:1000']]);
        abort_unless($payment->status === SubscriptionPayment::SUBMITTED && ($payment->receipt_path !== null || $payment->receipt_file_id !== null), 422,
            __('This payment is not waiting for review.'));
        $reviewer = 'admin:'.$request->user()->id;
        $changed = $data['decision'] === 'approve'
            ? $payments->approve($payment, $reviewer, $data['note'] ?? null)
            : $payments->reject($payment, $reviewer, $data['note'] ?? null);
        abort_unless($changed, 422, __('This payment was already reviewed.'));

        return response()->json(['payment' => $payment->toSummaryArray()]);
    }
}
