<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Orchid\Screen\AsSource;

class LeaderboardSnapshot extends Model
{
    use AsSource;

    protected $table = 'leaderboard_snapshots';
    public $timestamps = false;

    protected $casts = [
        'generated_at' => 'datetime',
        'cutoff_at' => 'datetime',
        'total_entries' => 'integer',
    ];

    public function entries(): HasMany
    {
        return $this->hasMany(LeaderboardSnapshotEntry::class, 'snapshot_id')->orderBy('rank');
    }
}
