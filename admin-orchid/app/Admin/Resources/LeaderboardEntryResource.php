<?php

declare(strict_types=1);

namespace App\Admin\Resources;

use App\Models\LeaderboardSnapshot;
use App\Models\LeaderboardSnapshotEntry;
use Dskripchenko\LaravelAdmin\Filter\InputFilter;
use Dskripchenko\LaravelAdmin\Resource\Resource;
use Dskripchenko\LaravelAdmin\Table\TableColumn;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

final class LeaderboardEntryResource extends Resource
{
    public static string $model = LeaderboardSnapshotEntry::class;

    public static string $icon = 'trophy';

    public static function slug(): string
    {
        return 'leaderboard-entries';
    }

    public static function label(): string
    {
        return 'Опубликованный Топ-50';
    }

    public static function permission(): string
    {
        return 'admin.doroga.leaderboard';
    }

    public function fields(): array
    {
        return [];
    }

    public function defaultOrder(): array
    {
        return [['column' => 'rank', 'direction' => 'asc']];
    }

    public function exportable(): array
    {
        return ['csv'];
    }

    public function indexQuery(): Builder
    {
        $latestId = LeaderboardSnapshot::query()
            ->orderByDesc('generated_at')
            ->orderByDesc('id')
            ->value('id');

        if (! $latestId) {
            return parent::indexQuery()->whereRaw('1 = 0');
        }

        return parent::indexQuery()->where('snapshot_id', $latestId);
    }

    public function recordTitle(Model $row): string
    {
        return '#'.$row->getAttribute('rank').' — '.$row->getAttribute('masked_display');
    }

    public function searchableFields(): array
    {
        return ['masked_display', 'player_key'];
    }

    public function columns(): array
    {
        return [
            TableColumn::make('rank')
                ->label('Место')
                ->sort()
                ->align('center'),

            TableColumn::make('masked_display')
                ->label('Отображается публично')
                ->search(),

            TableColumn::make('run_id')
                ->label('Заезд #')
                ->asLink('/admin/r/game-runs/{run_id}'),

            TableColumn::make('days_in_route')
                ->label('Дней')
                ->sort()
                ->align('right'),

            TableColumn::make('player_key')
                ->label('Ключ склейки')
                ->search()
                ->copyable(),
        ];
    }

    public function filters(): array
    {
        return [
            InputFilter::for('masked_display')->label('Отображаемое имя'),
            InputFilter::for('player_key')->label('Ключ склейки'),
        ];
    }
}
