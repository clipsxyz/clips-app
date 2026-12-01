<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('comment_reports', function (Blueprint $table) {
            $table->id();
            $table->uuid('reporter_user_id');
            $table->uuid('comment_id');
            $table->uuid('post_id')->nullable();
            $table->string('reason', 64)->nullable();
            $table->text('details')->nullable();
            $table->json('answers')->nullable();
            $table->string('status', 32)->default('pending');
            $table->timestamps();

            $table->foreign('reporter_user_id')->references('id')->on('users')->cascadeOnDelete();
            $table->foreign('comment_id')->references('id')->on('comments')->cascadeOnDelete();
            $table->unique(['reporter_user_id', 'comment_id']);
            $table->index(['comment_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('comment_reports');
    }
};
