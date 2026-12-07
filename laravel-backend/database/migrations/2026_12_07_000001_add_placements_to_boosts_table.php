<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('boosts', function (Blueprint $table) {
            // feed = newsfeed only; feed_and_stories = newsfeed + Shorts ads
            $table->string('placements', 32)->default('feed')->after('feed_type');
        });
    }

    public function down(): void
    {
        Schema::table('boosts', function (Blueprint $table) {
            $table->dropColumn('placements');
        });
    }
};
