<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'profile_views_enabled')) {
                $table->boolean('profile_views_enabled')->default(true)->after('is_private');
            }
        });

        if (! Schema::hasTable('profile_views')) {
            Schema::create('profile_views', function (Blueprint $table) {
                $table->id();
                $table->foreignUuid('viewer_id')->constrained('users')->cascadeOnDelete();
                $table->foreignUuid('viewed_user_id')->constrained('users')->cascadeOnDelete();
                $table->timestamp('viewed_at')->useCurrent();
                $table->timestamps();

                $table->unique(['viewer_id', 'viewed_user_id']);
                $table->index('viewed_at');
                $table->index(['viewed_user_id', 'viewed_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('profile_views');

        Schema::table('users', function (Blueprint $table) {
            if (Schema::hasColumn('users', 'profile_views_enabled')) {
                $table->dropColumn('profile_views_enabled');
            }
        });
    }
};
