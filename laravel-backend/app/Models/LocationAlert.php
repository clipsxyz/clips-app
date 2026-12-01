<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class LocationAlert extends Model
{
    protected $keyType = 'string';

    public $incrementing = false;

    protected $fillable = [
        'user_id',
        'location_key',
        'location_label',
        'city',
        'country',
        'notified_at',
    ];

    protected $casts = [
        'notified_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (LocationAlert $model) {
            if (empty($model->id)) {
                $model->id = (string) Str::uuid();
            }
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** Normalize feed filters like `venue:02 Mall` → `02 mall`. */
    public static function normalizeKey(string $raw): string
    {
        $key = trim($raw);
        $key = preg_replace('/^(venue|landmark):/i', '', $key) ?? $key;

        return mb_strtolower(trim($key));
    }
}
