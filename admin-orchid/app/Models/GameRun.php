<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class GameRun extends Model
{
    protected $table = 'game_runs';

    public $timestamps = false;

    protected $fillable = [
        'censored_label',
        'is_hidden',
    ];

    protected $casts = [
        'is_hidden' => 'boolean',
        'started_at' => 'datetime',
        'finished_at' => 'datetime',
        'submitted_at' => 'datetime',
        'duration_ms' => 'integer',
        'days_in_route' => 'integer',
        'crashes_total' => 'integer',
        'at_fault_crashes' => 'integer',
        'avg_speed_kmh' => 'float',
        'coins_collected' => 'integer',
        'years_completed' => 'integer',
    ];

    public function years(): HasMany
    {
        return $this->hasMany(GameRunYear::class, 'run_id')->orderBy('year_no');
    }
}
