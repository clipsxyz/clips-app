<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('users') && ! Schema::hasColumn('users', 'location_iso2')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('location_iso2', 2)->nullable()->after('location_national');
            });
        }

        if (Schema::hasTable('posts') && ! Schema::hasColumn('posts', 'location_iso2')) {
            Schema::table('posts', function (Blueprint $table) {
                $table->string('location_iso2', 2)->nullable()->after('location_national');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('users') && Schema::hasColumn('users', 'location_iso2')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('location_iso2');
            });
        }

        if (Schema::hasTable('posts') && Schema::hasColumn('posts', 'location_iso2')) {
            Schema::table('posts', function (Blueprint $table) {
                $table->dropColumn('location_iso2');
            });
        }
    }
};
