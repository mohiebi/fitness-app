<?php

use App\Models\Exercise;
use App\Models\User;
use App\Services\CoachingLifecycle;
use App\Services\TrainingPlans;
use Database\Seeders\MarketplaceDemoSeeder;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    $this->coach = User::factory()->publishedCoach()->create();
    $this->trainee = User::factory()->trainee()->create();
    $this->coaching = app(CoachingLifecycle::class)->startDirect($this->coach, $this->trainee);
});

test('unverified accounts cannot enter coaching pages or write coaching data', function () {
    $coach = User::factory()->unverified()->create();
    $this->actingAs($coach)->get('/dashboard')->assertRedirect(route('verification.notice'));
    $this->getJson('/fitnessos/clients')->assertForbidden();

    $trainee = User::factory()->trainee()->unverified()->create();
    $this->actingAs($trainee)->get('/app')->assertRedirect(route('verification.notice'));
    $this->postJson('/fitnessos/checkins', ['weight_kg' => 80])->assertForbidden();
});

test('registration sends an email verification link', function () {
    Notification::fake();
    $this->post('/register', ['name' => 'New Trainee', 'email' => 'new-trainee@example.com',
        'role' => 'client', 'password' => 'password', 'password_confirmation' => 'password'])->assertRedirect('/portal');

    Notification::assertSentTo(User::where('email', 'new-trainee@example.com')->firstOrFail(), VerifyEmail::class);
});

test('the marketplace demo includes discoverable coaches', function () {
    $this->seed(MarketplaceDemoSeeder::class);
    $this->getJson('/fitnessos/coaches')->assertOk()->assertJsonFragment(['slug' => 'sara']);
});

test('the coach trainee list reflects a submitted check-in', function () {
    $this->actingAs($this->trainee->fresh())->postJson('/fitnessos/checkins', ['weight_kg' => 80])->assertCreated();
    $clients = $this->actingAs($this->coach)->getJson('/fitnessos/clients')->assertOk()->json();

    expect($clients[0]['lastCheckin'])->not->toBe('No check-in yet');
    expect(strtotime($clients[0]['lastCheckin']))->toBe(now()->timestamp);
});

test('long chats include the newest messages in chronological order', function () {
    $rows = [];
    for ($i = 1; $i <= 505; $i++) {
        $rows[] = ['coach_id' => $this->coach->id, 'client_id' => $this->trainee->id, 'sender_id' => $this->trainee->id,
            'body' => 'Message '.$i, 'created_at' => now(), 'updated_at' => now()];
    }
    DB::table('fitnessos_messages')->insert($rows);

    $this->actingAs($this->trainee->fresh())->getJson('/fitnessos/messages?limit=50')->assertOk()
        ->assertJsonCount(50)->assertJsonPath('0.text', 'Message 456')->assertJsonPath('49.text', 'Message 505');
});

test('older chat pages use an exclusive cursor and cannot read another coach conversation', function () {
    for ($i = 1; $i <= 6; $i++) {
        DB::table('fitnessos_messages')->insert(['coach_id' => $this->coach->id, 'client_id' => $this->trainee->id,
            'sender_id' => $this->coach->id, 'body' => 'Message '.$i, 'created_at' => now(), 'updated_at' => now()]);
    }

    $page = $this->actingAs($this->coach)->getJson('/fitnessos/messages/'.$this->trainee->id.'?limit=3')
        ->assertOk()->assertJsonCount(3)->json();
    $this->getJson('/fitnessos/messages/'.$this->trainee->id.'?limit=3&before='.$page[0]['id'])
        ->assertOk()->assertJsonCount(3)->assertJsonPath('0.text', 'Message 1')->assertJsonPath('2.text', 'Message 3');

    $this->actingAs(User::factory()->publishedCoach()->create())
        ->getJson('/fitnessos/messages/'.$this->trainee->id.'?before='.$page[0]['id'])->assertNotFound();
});

test('invalid chat cursors and excessive page sizes are rejected', function () {
    $this->actingAs($this->trainee->fresh())->getJson('/fitnessos/messages?before=-1')->assertUnprocessable();
    $this->getJson('/fitnessos/messages?limit=501')->assertUnprocessable();
});

test('a trainee cannot log another coach private exercise', function () {
    $other = User::factory()->publishedCoach()->create();
    $private = Exercise::forceCreate(['coach_id' => $other->id, 'name' => 'Private exercise', 'muscle_group' => 'legs', 'equipment' => 'bodyweight']);

    $this->actingAs($this->trainee->fresh())->postJson('/fitnessos/workout-logs', [
        'title' => 'Free session', 'performed_on' => now()->toDateString(),
        'sets' => [['exercise_id' => $private->id, 'set_number' => 1, 'reps' => 8, 'completed' => true]],
    ])->assertJsonValidationErrors('sets');
    $this->assertDatabaseCount('workout_logs', 0);
});

test('a free session may use the current coach private exercise', function () {
    $exercise = Exercise::forceCreate(['coach_id' => $this->coach->id, 'name' => 'Coach exercise', 'muscle_group' => 'legs', 'equipment' => 'bodyweight']);

    $this->actingAs($this->trainee->fresh())->postJson('/fitnessos/workout-logs', [
        'title' => 'Free session', 'performed_on' => now()->toDateString(),
        'sets' => [['exercise_id' => $exercise->id, 'set_number' => 1, 'reps' => 8, 'completed' => true]],
    ])->assertCreated()->assertJsonPath('log.sets.0.exercise_name', 'Coach exercise');
});

test('planned sessions reject exercises outside the selected workout day', function () {
    $plans = app(TrainingPlans::class);
    $squat = Exercise::query()->where('name_en', 'Back squat')->firstOrFail();
    $bench = Exercise::query()->where('name_en', 'Bench press')->firstOrFail();
    $plan = $plans->create($this->coach, ['title' => 'Plan', 'trainee_id' => $this->trainee->id]);
    $plans->sync($this->coach, $plan, ['title' => 'Plan', 'days' => [
        ['title' => 'Squat day', 'exercises' => [['exercise_id' => $squat->id, 'sets' => 3, 'reps' => '8']]],
    ]]);
    $plans->activate($this->coach, $plan);

    $this->actingAs($this->trainee->fresh())->postJson('/fitnessos/workout-logs', [
        'plan_day_id' => $plan->days()->first()->id, 'performed_on' => now()->toDateString(),
        'sets' => [['exercise_id' => $bench->id, 'set_number' => 1, 'reps' => 8, 'completed' => true]],
    ])->assertJsonValidationErrors('sets');
});

test('ending coaching removes the current plan while preserving logged session history', function () {
    $plans = app(TrainingPlans::class);
    $squat = Exercise::query()->where('name_en', 'Back squat')->firstOrFail();
    $plan = $plans->create($this->coach, ['title' => 'Old coach plan', 'trainee_id' => $this->trainee->id]);
    $plans->sync($this->coach, $plan, ['title' => 'Old coach plan', 'days' => [
        ['title' => 'Day A', 'exercises' => [['exercise_id' => $squat->id, 'sets' => 3, 'reps' => '8']]],
    ]]);
    $plans->activate($this->coach, $plan);
    $dayId = $plan->days()->first()->id;
    $this->actingAs($this->trainee->fresh())->postJson('/fitnessos/workout-logs', [
        'plan_day_id' => $dayId, 'performed_on' => now()->toDateString(),
        'sets' => [['exercise_id' => $squat->id, 'set_number' => 1, 'reps' => 8, 'completed' => true]],
    ])->assertCreated();

    app(CoachingLifecycle::class)->end($this->coaching, $this->trainee->fresh());
    $this->actingAs($this->trainee->fresh())->getJson('/fitnessos/my-plan')->assertOk()->assertJsonPath('plan', null);
    $this->getJson('/fitnessos/workout-logs')->assertOk()->assertJsonCount(1);

    $next = User::factory()->publishedCoach()->create();
    app(CoachingLifecycle::class)->accept(app(CoachingLifecycle::class)->request($this->trainee->fresh(), $next->coachProfile), $next);
    $this->actingAs($this->trainee->fresh())->getJson('/fitnessos/my-plan')->assertOk()->assertJsonPath('plan', null);
});
