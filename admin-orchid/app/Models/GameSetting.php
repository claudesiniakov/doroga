<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Orchid\Screen\AsSource;

class GameSetting extends Model
{
    use AsSource;

    protected $table = 'game_settings';
    public $timestamps = false;
    public $incrementing = false;

    protected $fillable = [
        'id',
        'osago_start_price',
        'kasko_start_price',
        'fine_no_osago',
        'fine_chase_first',
        'fine_chase_second',
        'repair_price_base',
        'charge_price',
        'tow_price',
        'updated_at',
    ];

    protected $casts = [
        'osago_start_price' => 'integer',
        'kasko_start_price' => 'integer',
        'fine_no_osago' => 'integer',
        'fine_chase_first' => 'integer',
        'fine_chase_second' => 'integer',
        'repair_price_base' => 'integer',
        'charge_price' => 'integer',
        'tow_price' => 'integer',
        'updated_at' => 'datetime',
    ];
}
