<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StoryReport extends Model
{
    protected $fillable = [
        'reporter_user_id',
        'story_id',
        'reason',
        'details',
        'answers',
        'status',
    ];

    protected $casts = [
        'answers' => 'array',
    ];

    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reporter_user_id');
    }

    public function story(): BelongsTo
    {
        return $this->belongsTo(Story::class, 'story_id');
    }
}
