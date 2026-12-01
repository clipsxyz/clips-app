<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('posts') || Schema::hasColumn('posts', 'link_url')) {
            return;
        }

        Schema::table('posts', function (Blueprint $table) {
            $table->string('link_url', 2048)->nullable()->after('link_preview');
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('posts') || ! Schema::hasColumn('posts', 'link_url')) {
            return;
        }

        Schema::table('posts', function (Blueprint $table) {
            $table->dropColumn('link_url');
        });
    }
};
