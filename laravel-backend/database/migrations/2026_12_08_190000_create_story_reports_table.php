<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('story_reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('reporter_user_id')->constrained('users')->cascadeOnDelete();
            $table->uuid('story_id');
            $table->string('reason', 64)->nullable();
            $table->text('details')->nullable();
            $table->json('answers')->nullable();
            $table->string('status', 32)->default('pending');
            $table->timestamps();
            $table->unique(['reporter_user_id', 'story_id']);
            $table->foreign('story_id')->references('id')->on('stories')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('story_reports');
    }
};
