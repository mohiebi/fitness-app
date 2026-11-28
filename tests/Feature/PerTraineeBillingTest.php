<?php

use App\Models\Coaching;
use App\Models\SubscriptionPayment;
use App\Models\User;
use App\Services\CoachingLifecycle;
use App\Services\Payments\SubscriptionPayments;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    app()->setLocale('en');
    config(['fitnessos.trainee_price' => 299000, 'fitnessos.payment_card.number' => '0000-0000-0000-0000',
        'fitnessos.payment_card.holder' => 'QA FitnessOS', 'fitnessos.telegram.bot_token' => null]);
    Storage::fake('local');
    $this->coach = User::factory()->publishedCoach()->create();
    $this->admin = User::factory()->create(['role' => 'admin']);
});

function capacityPayment(User $coach, string $plan = 'per_trainee', int $quantity = 3): SubscriptionPayment
{
    return app(SubscriptionPayments::class)->start($coach, $plan, $quantity, SubscriptionPayment::CARD_TRANSFER);
}

function submitCapacityReceipt(SubscriptionPayment $payment): void
{
    test()->actingAs($payment->coach)->post('/fitnessos/billing/payments/'.$payment->id.'/receipt', [
        'receipt' => UploadedFile::fake()->image('receipt.png'),
    ], ['Accept' => 'application/json'])->assertOk();
}

test('billing offers per-trainee and ten-for-eight pricing without requiring Telegram', function () {
    $this->actingAs($this->coach)->getJson('/fitnessos/billing')->assertOk()
        ->assertJsonPath('unit_price', 299000)->assertJsonPath('card_transfer_enabled', true)
        ->assertJsonPath('telegram_enabled', false)->assertJsonCount(2, 'plans')
        ->assertJsonPath('plans.0.key', 'per_trainee')->assertJsonPath('plans.1.price', 2392000);
    $this->postJson('/fitnessos/billing/payments', ['plan' => 'per_trainee', 'quantity' => 3,
        'amount' => 1, 'trainee_limit' => 1000])->assertCreated()
        ->assertJsonPath('amount', 897000)->assertJsonPath('trainee_limit', 3)->assertJsonPath('method', 'card_transfer');
    expect($this->coach->subscription()->first()->onTrial())->toBeTrue();
});

test('a bundle grants ten slots for eight unit prices and captures the pricing snapshot', function () {
    $payment = capacityPayment($this->coach, 'bundle_10', 1);
    expect($payment->amount)->toBe(2392000)->and($payment->trainee_limit)->toBe(10)->and($payment->unit_price)->toBe(299000);
    submitCapacityReceipt($payment);
    config(['fitnessos.trainee_price' => 900000, 'fitnessos.plans.bundle_10.max_trainees' => 2]);
    $this->actingAs($this->admin)->postJson('/fitnessos/billing/reviews/'.$payment->id, ['decision' => 'approve'])->assertOk();
    expect($this->coach->subscription()->first()->maxTrainees())->toBe(10);
    expect($payment->fresh()->amount)->toBe(2392000);
});

test('checkout rejects invalid quantities and retired public plans', function (array $payload) {
    $this->actingAs($this->coach)->postJson('/fitnessos/billing/payments', $payload)->assertUnprocessable();
    $this->assertDatabaseCount('subscription_payments', 0);
})->with([
    [['plan' => 'per_trainee', 'quantity' => 0]],
    [['plan' => 'per_trainee', 'quantity' => 1.5]],
    [['plan' => 'per_trainee', 'quantity' => 1001]],
    [['plan' => 'bundle_10', 'quantity' => 2]],
    [['plan' => 'starter']],
    [['plan' => 'pro']],
]);

test('one open order is reused and conflicting or submitted orders cannot be duplicated', function () {
    $payment = capacityPayment($this->coach);
    expect(capacityPayment($this->coach)->id)->toBe($payment->id);
    $this->actingAs($this->coach)->postJson('/fitnessos/billing/payments', ['plan' => 'bundle_10'])->assertUnprocessable();
    submitCapacityReceipt($payment);
    expect(capacityPayment($this->coach)->id)->toBe($payment->id);
    $this->postJson('/fitnessos/billing/payments/'.$payment->id.'/cancel')->assertUnprocessable();
    $this->assertDatabaseCount('subscription_payments', 1);
});

test('receipt files stay private and only the owner and an admin can download them', function () {
    $payment = capacityPayment($this->coach);
    submitCapacityReceipt($payment);
    $payment->refresh();
    Storage::disk('local')->assertExists($payment->receipt_path);
    $url = '/fitnessos/billing/payments/'.$payment->id.'/receipt';
    $this->get($url)->assertOk()->assertHeader('X-Content-Type-Options', 'nosniff');
    $this->actingAs($this->admin)->get($url)->assertOk();
    $this->actingAs(User::factory()->publishedCoach()->create())->get($url)->assertNotFound();
    $this->actingAs(User::factory()->trainee()->create())->get($url)->assertForbidden();
    $this->actingAs($this->coach)->getJson('/fitnessos/billing')->assertDontSee($payment->receipt_path);
});

test('invalid receipts and uploads by other coaches cannot change an order', function () {
    $payment = capacityPayment($this->coach);
    $url = '/fitnessos/billing/payments/'.$payment->id.'/receipt';
    $this->actingAs($this->coach)->post($url, ['receipt' => UploadedFile::fake()->create('script.html', 2, 'text/html')],
        ['Accept' => 'application/json'])->assertUnprocessable();
    $this->post($url, ['receipt' => UploadedFile::fake()->create('large.pdf', 6000, 'application/pdf')],
        ['Accept' => 'application/json'])->assertUnprocessable();
    $this->actingAs(User::factory()->publishedCoach()->create())->post($url, ['receipt' => UploadedFile::fake()->image('other.png')],
        ['Accept' => 'application/json'])->assertNotFound();
    expect($payment->fresh()->status)->toBe(SubscriptionPayment::PENDING);
    expect(Storage::disk('local')->allFiles())->toBe([]);
});

test('a PDF receipt can be submitted without Telegram', function () {
    $payment = capacityPayment($this->coach);
    $this->actingAs($this->coach)->post('/fitnessos/billing/payments/'.$payment->id.'/receipt', [
        'receipt' => UploadedFile::fake()->create('transfer.pdf', 20, 'application/pdf'),
    ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('payment.status', 'submitted');
    Storage::disk('local')->assertExists($payment->fresh()->receipt_path);
});

test('admin approval activates the purchased limit exactly once and coaches cannot review payments', function () {
    $payment = capacityPayment($this->coach);
    submitCapacityReceipt($payment);
    $url = '/fitnessos/billing/reviews/'.$payment->id;
    $this->actingAs($this->coach)->getJson('/fitnessos/billing/reviews')->assertForbidden();
    $this->postJson($url, ['decision' => 'approve'])->assertForbidden();
    $this->actingAs($this->admin)->getJson('/fitnessos/billing/reviews')->assertOk()->assertJsonCount(1, 'data');
    $this->postJson($url, ['decision' => 'approve'])->assertOk();
    $subscription = $this->coach->subscription()->first();
    expect($subscription->maxTrainees())->toBe(3)->and($subscription->isActive())->toBeTrue();
    $ends = $subscription->paid_until->toIso8601String();
    $this->postJson($url, ['decision' => 'approve'])->assertUnprocessable();
    expect($subscription->fresh()->paid_until->toIso8601String())->toBe($ends);
    expect($payment->fresh()->reviewed_by)->toBe('admin:'.$this->admin->id);
});

test('an order without a receipt cannot be approved through the review API', function () {
    $payment = capacityPayment($this->coach);
    $this->actingAs($this->admin)->postJson('/fitnessos/billing/reviews/'.$payment->id, ['decision' => 'approve'])->assertUnprocessable();
    expect($this->coach->subscription()->first()->onTrial())->toBeTrue();
});

test('rejection requires a reason and leaves capacity unchanged', function () {
    $payment = capacityPayment($this->coach);
    submitCapacityReceipt($payment);
    $this->actingAs($this->admin)->postJson('/fitnessos/billing/reviews/'.$payment->id, ['decision' => 'reject'])->assertUnprocessable();
    $this->postJson('/fitnessos/billing/reviews/'.$payment->id, ['decision' => 'reject', 'note' => 'The amount does not match.'])->assertOk();
    expect($payment->fresh()->status)->toBe(SubscriptionPayment::REJECTED);
    expect($this->coach->subscription()->first()->onTrial())->toBeTrue();
    $this->actingAs($this->coach)->getJson('/fitnessos/billing')->assertJsonPath('payments.0.review_note', 'The amount does not match.');
    expect(capacityPayment($this->coach)->id)->not->toBe($payment->id);
});

test('stale receipt and cancel operations cannot reopen or cancel a paid order', function () {
    $payment = capacityPayment($this->coach);
    $stale = $payment->replicate();
    $stale->id = $payment->id;
    submitCapacityReceipt($payment);
    $service = app(SubscriptionPayments::class);
    $service->approve($payment, 'qa');
    expect($service->attachReceipt($stale, '123', 'photo:stale'))->toBeFalse();
    expect($service->cancel($stale))->toBeFalse();
    expect($payment->fresh()->status)->toBe(SubscriptionPayment::PAID);
});

test('renewing the same capacity preserves paid days and mid-period capacity changes are explicit', function () {
    $this->freezeTime();
    $service = app(SubscriptionPayments::class);
    $service->approve(capacityPayment($this->coach), 'qa');
    $ends = $this->coach->subscription()->first()->paid_until;
    $this->travel(5)->days();
    $this->actingAs($this->coach)->postJson('/fitnessos/billing/payments', ['plan' => 'bundle_10'])->assertUnprocessable();
    $service->approve(capacityPayment($this->coach), 'qa');
    expect($this->coach->subscription()->first()->paid_until->toIso8601String())->toBe($ends->addDays(30)->toIso8601String());
});

test('paid capacity is enforced for requests and invitations and freed when coaching ends', function () {
    app(SubscriptionPayments::class)->approve(capacityPayment($this->coach, 'per_trainee', 1), 'qa');
    $trainee = User::factory()->trainee()->create();
    $coaching = app(CoachingLifecycle::class)->startDirect($this->coach, $trainee);
    $next = User::factory()->trainee()->create();
    $request = Coaching::create(['coach_id' => $this->coach->id, 'trainee_id' => $next->id, 'status' => Coaching::REQUESTED]);
    $this->actingAs($this->coach)->postJson('/fitnessos/coachings/'.$request->id.'/accept')->assertUnprocessable();
    $this->postJson('/fitnessos/clients', ['name' => 'Over capacity', 'email' => 'over-capacity@example.com'])->assertUnprocessable();
    $this->assertDatabaseMissing('users', ['email' => 'over-capacity@example.com']);
    app(CoachingLifecycle::class)->end($coaching, $this->coach);
    $this->postJson('/fitnessos/coachings/'.$request->id.'/accept')->assertOk();
});

test('coaches cannot purchase less capacity than their active trainees', function () {
    app(CoachingLifecycle::class)->startDirect($this->coach, User::factory()->trainee()->create());
    app(CoachingLifecycle::class)->startDirect($this->coach, User::factory()->trainee()->create());
    $this->actingAs($this->coach)->postJson('/fitnessos/billing/payments', ['plan' => 'per_trainee', 'quantity' => 1])->assertUnprocessable();
});

test('missing card configuration disables checkout with a useful response', function () {
    config(['fitnessos.payment_card.number' => null]);
    $this->actingAs($this->coach)->getJson('/fitnessos/billing')->assertJsonPath('card_transfer_enabled', false)->assertJsonPath('payment_card', null);
    $this->postJson('/fitnessos/billing/payments', ['plan' => 'per_trainee', 'quantity' => 1])->assertStatus(503);
});
