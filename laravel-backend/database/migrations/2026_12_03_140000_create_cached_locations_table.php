<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Google Places / Geocoding response cache (≤30-day TTL for Maps Platform policy).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cached_locations', function (Blueprint $table) {
            $table->id();
            $table->string('cache_key', 191)->unique();
            $table->enum('query_type', ['autocomplete', 'details', 'geocode']);
            $table->string('place_id', 255)->nullable()->index();
            $table->string('normalized_query', 500)->nullable();
            $table->json('response_json');
            $table->timestamp('expires_at')->index();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cached_locations');
    }
};
