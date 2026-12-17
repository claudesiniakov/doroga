<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Orchid\Filters\Filterable;
use Orchid\Filters\Types\Like;
use Orchid\Filters\Types\Where;
use Orchid\Screen\AsSource;

class GameRun extends Model
{
    use AsSource, Filterable;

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

    protected $allowedFilters = [
        'session_cookie' => Like::class,
        'email_raw' => Like::class,
        'email_normalized' => Like::class,
        'end_reason' => Where::class,
        'is_hidden' => Where::class,
    ];

    protected $allowedSorts = [
        'id',
        'started_at',
        'finished_at',
        'duration_ms',
        'days_in_route',
        'crashes_total',
        'coins_collected',
        'avg_speed_kmh',
    ];

    public function years(): HasMany
    {
        return $this->hasMany(GameRunYear::class, 'run_id')->orderBy('year_no');
    }
}
