<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('location_alerts')) {
            return;
        }

        Schema::create('location_alerts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('location_key', 200);
            $table->string('location_label', 200)->nullable();
            $table->string('city', 120)->nullable();
            $table->string('country', 120)->nullable();
            $table->timestamp('notified_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'location_key']);
            $table->index('location_key');
            $table->index('notified_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('location_alerts');
    }
};
