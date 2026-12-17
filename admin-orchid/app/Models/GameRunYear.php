<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Orchid\Screen\AsSource;

class GameRunYear extends Model
{
    use AsSource;

    protected $table = 'game_run_years';
    public $timestamps = false;

    protected $casts = [
        'year_no' => 'integer',
        'had_osago' => 'boolean',
        'had_kasko' => 'boolean',
        'kasko_aggregate_limit' => 'boolean',
        'kasko_limit_coins' => 'integer',
        'osago_price' => 'integer',
        'kasko_price' => 'integer',
        'crashes' => 'integer',
        'at_fault_crashes' => 'integer',
        'avg_speed_kmh' => 'float',
        'coins_collected' => 'integer',
    ];

    public function run(): BelongsTo
    {
        return $this->belongsTo(GameRun::class, 'run_id');
    }
}
