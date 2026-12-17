<?php

declare(strict_types=1);

namespace App\Admin\Screens;

use App\Admin\Resources\GameRunResource;
use App\Admin\Resources\LeaderboardEntryResource;
use App\Models\LeaderboardSnapshot;
use App\Services\JavaBackendClient;
use Dskripchenko\LaravelAdmin\Action\Button;
use Dskripchenko\LaravelAdmin\Action\Link;
use Dskripchenko\LaravelAdmin\Layout\Layout;
use Dskripchenko\LaravelAdmin\Resource\ActionFailedException;
use Dskripchenko\LaravelAdmin\Screen\Screen;

final class LeaderboardScreen extends Screen
{
    public static function slug(): string
    {
        return 'leaderboard';
    }

    public function name(): string
    {
        return 'Турнирная таблица (Топ-50) и цензура';
    }

    public function description(): ?string
    {
        return 'Витрина Топ-50 обновляется автоматически каждый день в 12:00 МСК с отсрочкой 1 день. Здесь можно цензурировать или скрывать записи и запускать пересчёт.';
    }

    public function permission(): array|string|null
    {
        return 'admin.doroga.leaderboard.view';
    }

    public function query(mixed ...$params): array
    {
        return [];
    }

    public function commandBar(): array
    {
        return [
            Link::make('Открыть публичный /leaderboard')
                ->withName('open-public-leaderboard')
                ->icon('external-link')
                ->href((string) config('doroga.public_leaderboard_url', '/leaderboard'))
                ->target('_blank'),

            Button::make('Пересчитать (с отсрочкой 1 дн.)')
                ->withName('rebuild-delayed')
                ->icon('refresh-cw')
                ->method('rebuildWithDelay')
                ->permission('admin.doroga.leaderboard.manage'),

            Button::make('Пересчитать немедленно')
                ->withName('rebuild-immediate')
                ->icon('zap')
                ->primary()
                ->method('rebuildImmediate')
                ->permission('admin.doroga.leaderboard.manage')
                ->confirm('Обновить публичный Топ-50 прямо сейчас, включив сегодняшние заезды?'),
        ];
    }

    public function layout(): array
    {
        return [
            Layout::markdown(fn (): string => $this->snapshotSummary()),

            Layout::tabs([
                'Опубликованный Топ-50' => Layout::resourceIndex(LeaderboardEntryResource::class)
                    ->queryKey('published'),
                'Модерация результатов' => Layout::resourceIndex(GameRunResource::class)
                    ->scope('with_email')
                    ->queryKey('candidates')
                    ->rowOpen('drawer'),
            ])
                ->persistInQuery('tab')
                ->keys(['published', 'candidates']),
        ];
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    public function rebuildWithDelay(array $state): array
    {
        $res = app(JavaBackendClient::class)->rebuildLeaderboard(true);
        if (! ($res['ok'] ?? false)) {
            throw new ActionFailedException('Не удалось связаться с Java API для пересчёта таблицы.');
        }

        return [
            'message' => 'Витрина Топ-50 пересчитана (с отсрочкой 1 день).',
            'refresh' => true,
        ];
    }

    /**
     * @param  array<string, mixed>  $state
     * @return array<string, mixed>
     */
    public function rebuildImmediate(array $state): array
    {
        $res = app(JavaBackendClient::class)->rebuildLeaderboard(false);
        if (! ($res['ok'] ?? false)) {
            throw new ActionFailedException('Не удалось связаться с Java API для пересчёта таблицы.');
        }

        return [
            'message' => 'Витрина Топ-50 немедленно обновлена.',
            'refresh' => true,
        ];
    }

    private function snapshotSummary(): string
    {
        $snapshot = LeaderboardSnapshot::query()
            ->orderByDesc('generated_at')
            ->orderByDesc('id')
            ->first();

        if (! $snapshot) {
            return '> Текущий снапшот ещё не сформирован. Нажмите **«Пересчитать»**, чтобы собрать Топ-50.';
        }

        $generated = $snapshot->generated_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—';
        $cutoff = $snapshot->cutoff_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—';

        return "> **Текущий снапшот #{$snapshot->id}:** собран **{$generated} МСК**, отсечка заездов до **{$cutoff} МСК**, записей в витрине: **{$snapshot->total_entries}**.";
    }
}
