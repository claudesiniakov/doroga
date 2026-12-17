<?php

declare(strict_types=1);

namespace App\Admin\Screens;

use App\Models\GameRun;
use App\Models\GameSetting;
use App\Models\LeaderboardSnapshot;
use App\Services\EmailMasker;
use Dskripchenko\LaravelAdmin\Table\TableColumn;
use Dskripchenko\LaravelAdmin\Widget\DashboardScreen;
use Dskripchenko\LaravelAdmin\Widget\MarkdownWidget;
use Dskripchenko\LaravelAdmin\Widget\RecentListWidget;
use Dskripchenko\LaravelAdmin\Widget\StatsOverviewWidget;
use Illuminate\Support\Carbon;

final class OverviewDashboardScreen extends DashboardScreen
{
    public static function slug(): string
    {
        return 'overview';
    }

    public function name(): string
    {
        return 'Обзор — Автогод';
    }

    public function description(): ?string
    {
        return 'Ключевые показатели игры, последние заезды и состояние турнирной таблицы.';
    }

    public function permission(): array|string|null
    {
        return 'admin.doroga.overview';
    }

    public function periods(): ?array
    {
        return [];
    }

    public function widgets(): array
    {
        $totalRuns = GameRun::query()->count();
        $finishedRuns = GameRun::query()->whereNotNull('finished_at')->count();
        $emailRuns = GameRun::query()->whereNotNull('email_normalized')->count();
        $moderatedRuns = GameRun::query()
            ->where(static function ($q): void {
                $q->where('is_hidden', true)->orWhereNotNull('censored_label');
            })
            ->count();

        $latestSnapshot = LeaderboardSnapshot::query()
            ->orderByDesc('generated_at')
            ->orderByDesc('id')
            ->first();
        $topCount = $latestSnapshot?->total_entries ?? 0;

        $settings = GameSetting::query()->find(1);
        $osago = $settings?->osago_start_price ?? 10;
        $kasko = $settings?->kasko_start_price ?? 40;

        $snapshotInfo = $latestSnapshot
            ? sprintf(
                'Последний снапшот: **%s МСК** (отсечка: %s МСК, записей: %d).',
                $latestSnapshot->generated_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—',
                $latestSnapshot->cutoff_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—',
                $topCount,
            )
            : 'Снапшот турнирной таблицы ещё не сформирован.';

        $leaderboardUrl = (string) config('doroga.public_leaderboard_url', '/leaderboard');

        return [
            StatsOverviewWidget::make('doroga-stats')
                ->title('Статистика игры')
                ->size(12)
                ->stat('Всего заездов', $totalRuns, 'blue', 'gauge', '/r/game-runs')
                ->stat('Завершено', $finishedRuns, 'green', 'flag', '/r/game-runs')
                ->stat('С эл. почтой', $emailRuns, 'info', 'mail', '/screens/leaderboard?tab=candidates')
                ->stat('В Топ-50', $topCount, 'warning', 'trophy', '/screens/leaderboard')
                ->stat('Модерация / скрыто', $moderatedRuns, $moderatedRuns > 0 ? 'danger' : 'gray', 'shield-alert', '/r/game-runs')
                ->stat('ОСАГО / каско', "{$osago} / {$kasko} мон.", 'primary', 'sliders-horizontal', '/screens/game-settings'),

            RecentListWidget::make('doroga-recent-runs')
                ->title('Последние 10 заездов')
                ->size(8)
                ->model(GameRun::class)
                ->orderBy('id', 'desc')
                ->limit(10)
                ->column(TableColumn::make('id')->label('#')->align('right'))
                ->column(TableColumn::make('started_at')->label('Старт (МСК)')->format(
                    static fn ($v) => $v ? Carbon::parse((string) $v)->timezone('Europe/Moscow')->format('d.m.Y H:i') : '—',
                ))
                ->column(TableColumn::make('email_raw')->label('Игрок')->format(
                    static fn ($v, array $row) => ! empty($row['censored_label'])
                        ? (string) $row['censored_label']
                        : ($v ? EmailMasker::mask((string) $v) : 'Аноним'),
                ))
                ->column(TableColumn::make('days_in_route')->label('Дней')->align('right'))
                ->column(TableColumn::make('crashes_total')->label('ДТП')->align('right'))
                ->column(TableColumn::make('coins_collected')->label('Монет')->align('right'))
                ->column(TableColumn::make('end_reason')->label('Финиш')->asBadge([
                    'wreck' => ['label' => 'Разбита', 'tone' => 'danger'],
                    'total' => ['label' => 'Тотал', 'tone' => 'danger'],
                    'charge' => ['label' => 'Разряд', 'tone' => 'warning'],
                    'arrest' => ['label' => 'Арест', 'tone' => 'danger'],
                    'quit' => ['label' => 'Выход', 'tone' => 'neutral'],
                ]))
                ->linkTo('game-runs'),

            MarkdownWidget::make('doroga-info')
                ->title('Справка и ссылки')
                ->size(4)
                ->content(<<<MD
### Витрина Топ-50

{$snapshotInfo}

Автообновление запускается ежедневно в **12:00 МСК** с отсрочкой **1 день**.

### Быстрые ссылки

- [Публичная таблица лидеров]({$leaderboardUrl})
- [Открыть игру](/)
- Управление тарифами и штрафами — раздел **Настройки игры** (кэш Java API сбрасывается автоматически после сохранения).
MD),
        ];
    }
}
