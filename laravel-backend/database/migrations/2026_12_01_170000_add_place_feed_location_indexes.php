<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Speed venue / neighborhood / city feed filters that match on place text + coords.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('posts')) {
            return;
        }

        Schema::table('posts', function (Blueprint $table) {
            if (Schema::hasColumn('posts', 'venue')) {
                $table->index('venue', 'posts_venue_idx');
            }
            if (Schema::hasColumn('posts', 'landmark')) {
                $table->index('landmark', 'posts_landmark_idx');
            }
            if (Schema::hasColumn('posts', 'location_local')) {
                $table->index('location_local', 'posts_location_local_idx');
            }
            if (Schema::hasColumn('posts', 'location_regional')) {
                $table->index('location_regional', 'posts_location_regional_idx');
            }
            if (Schema::hasColumn('posts', 'latitude') && Schema::hasColumn('posts', 'longitude')) {
                // Composite may already exist from 2026_08_18 geo migration — ignore duplicates.
                try {
                    $table->index(['latitude', 'longitude'], 'posts_lat_lng_feed_idx');
                } catch (\Throwable $e) {
                    // index already present
                }
            }
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('posts')) {
            return;
        }

        Schema::table('posts', function (Blueprint $table) {
            foreach ([
                'posts_venue_idx',
                'posts_landmark_idx',
                'posts_location_local_idx',
                'posts_location_regional_idx',
                'posts_lat_lng_feed_idx',
            ] as $index) {
                try {
                    $table->dropIndex($index);
                } catch (\Throwable $e) {
                    // ignore missing
                }
            }
        });
    }
};
