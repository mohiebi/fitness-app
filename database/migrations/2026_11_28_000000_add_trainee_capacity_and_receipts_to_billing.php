<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('coach_subscriptions', function (Blueprint $table): void {
            $table->unsignedInteger('trainee_limit')->nullable();
        });
        Schema::table('subscription_payments', function (Blueprint $table): void {
            $table->unsignedInteger('trainee_limit')->nullable();
            $table->unsignedInteger('quantity')->nullable();
            $table->unsignedBigInteger('unit_price')->nullable();
            $table->string('receipt_path')->nullable();
            $table->string('receipt_original_name')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->text('review_note')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('coach_subscriptions', fn (Blueprint $table) => $table->dropColumn('trainee_limit'));
        Schema::table('subscription_payments', fn (Blueprint $table) => $table->dropColumn([
            'trainee_limit', 'quantity', 'unit_price', 'receipt_path', 'receipt_original_name', 'submitted_at', 'review_note',
        ]));
    }
};
