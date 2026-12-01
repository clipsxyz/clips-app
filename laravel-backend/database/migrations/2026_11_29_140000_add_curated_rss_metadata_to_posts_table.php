<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('posts')) {
            return;
        }

        Schema::table('posts', function (Blueprint $table) {
            if (! Schema::hasColumn('posts', 'source_type')) {
                $table->string('source_type', 32)->default('user')->after('source_url');
            }
            if (! Schema::hasColumn('posts', 'is_curated')) {
                $table->boolean('is_curated')->default(false)->after('source_type');
            }
            if (! Schema::hasColumn('posts', 'source_title')) {
                $table->string('source_title', 500)->nullable()->after('is_curated');
            }
            if (! Schema::hasColumn('posts', 'source_publisher')) {
                $table->string('source_publisher', 255)->nullable()->after('source_title');
            }
            if (! Schema::hasColumn('posts', 'source_published_at')) {
                $table->timestamp('source_published_at')->nullable()->after('source_publisher');
            }
            if (! Schema::hasColumn('posts', 'source_metadata')) {
                $table->json('source_metadata')->nullable()->after('source_published_at');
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
                'source_metadata',
                'source_published_at',
                'source_publisher',
                'source_title',
                'is_curated',
                'source_type',
            ] as $column) {
                if (Schema::hasColumn('posts', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
