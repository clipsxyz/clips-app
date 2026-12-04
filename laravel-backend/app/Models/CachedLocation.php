<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CachedLocation extends Model
{
    protected $table = 'cached_locations';

    protected $fillable = [
        'cache_key',
        'query_type',
        'place_id',
        'normalized_query',
        'response_json',
        'expires_at',
    ];

    protected $casts = [
        'response_json' => 'array',
        'expires_at' => 'datetime',
    ];
}
