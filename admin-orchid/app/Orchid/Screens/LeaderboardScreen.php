<?php

declare(strict_types=1);

namespace App\Orchid\Screens;

use App\Models\GameRun;
use App\Models\LeaderboardSnapshot;
use App\Models\LeaderboardSnapshotEntry;
use App\Services\EmailMasker;
use App\Services\JavaBackendClient;
use Illuminate\Http\Request;
use Orchid\Screen\Actions\Button;
use Orchid\Screen\Actions\Link;
use Orchid\Screen\Actions\ModalToggle;
use Orchid\Screen\Fields\CheckBox;
use Orchid\Screen\Fields\Input;
use Orchid\Screen\Screen;
use Orchid\Screen\TD;
use Orchid\Support\Facades\Layout;
use Orchid\Support\Facades\Toast;

class LeaderboardScreen extends Screen
{
    public function query(): iterable
    {
        $latestSnapshot = LeaderboardSnapshot::query()
            ->with('entries.run')
            ->orderByDesc('generated_at')
            ->orderByDesc('id')
            ->first();

        $candidates = GameRun::query()
            ->whereNotNull('email_normalized')
            ->whereNotNull('duration_ms')
            ->where('duration_ms', '>', 0)
            ->filters()
            ->orderByDesc('duration_ms')
            ->orderBy('id')
            ->paginate(50);

        return [
            'snapshot' => $latestSnapshot,
            'published' => $latestSnapshot ? $latestSnapshot->entries : collect(),
            'candidates' => $candidates,
        ];
    }

    public function name(): ?string
    {
        return 'Турнирная таблица (Топ-50) и цензура';
    }

    public function description(): ?string
    {
        return 'Витрина Топ-50 обновляется автоматически каждый день в 12:00 МСК с отсрочкой 1 день. Здесь можно цензурировать или скрывать записи.';
    }

    public function commandBar(): iterable
    {
        return [
            Link::make('Открыть публичный /leaderboard')
                ->icon('bs.box-arrow-up-right')
                ->href((string) config('doroga.public_leaderboard_url', '/leaderboard'))
                ->target('_blank'),

            Button::make('Пересчитать Топ-50 (с отсрочкой 1 дн.)')
                ->icon('bs.arrow-clockwise')
                ->method('rebuildWithDelay'),

            Button::make('Пересчитать немедленно (без отсрочки)')
                ->icon('bs.lightning')
                ->confirm('Обновить публичный Топ-50 прямо сейчас, включив сегодняшние заезды?')
                ->method('rebuildImmediate'),
        ];
    }

    public function layout(): iterable
    {
        return [
            Layout::table('published', [
                TD::make('rank', 'Место')->alignCenter(),
                TD::make('masked_display', 'Отображается публично'),
                TD::make('run_id', 'Заезд')
                    ->render(fn (LeaderboardSnapshotEntry $e) => Link::make("#{$e->run_id}")
                        ->route('platform.doroga.runs.detail', $e->run_id)),
                TD::make('days_in_route', 'Дней')->alignRight(),
                TD::make('player_key', 'Ключ склейки'),
            ])->title('Опубликованная витрина Топ-50 (текущий снапшот)'),

            Layout::table('candidates', [
                TD::make('id', '#')
                    ->render(fn (GameRun $r) => Link::make("#{$r->id}")->route('platform.doroga.runs.detail', $r->id)),
                TD::make('email_raw', 'Эл. почта (полная)')
                    ->filter(TD::FILTER_TEXT),
                TD::make('display', 'Публичное отображение')
                    ->render(fn (GameRun $r) => $r->censored_label
                        ? '<span class="badge bg-warning text-dark">Цензура</span> ' . e($r->censored_label)
                        : e(EmailMasker::mask($r->email_raw))),
                TD::make('days_in_route', 'Дней')->alignRight(),
                TD::make('finished_at', 'Завершён (МСК)')
                    ->render(fn (GameRun $r) => $r->finished_at?->timezone('Europe/Moscow')->format('d.m.Y H:i') ?? '—'),
                TD::make('is_hidden', 'Статус')
                    ->render(fn (GameRun $r) => $r->is_hidden
                        ? '<span class="badge bg-danger">Скрыт</span>'
                        : '<span class="badge bg-success">Активен</span>'),
                TD::make('actions', 'Модерация')
                    ->alignRight()
                    ->render(fn (GameRun $r) => ModalToggle::make('Цензурировать')
                        ->modal('censorModal')
                        ->method('saveModeration', ['run' => $r->id])
                        ->asyncParameters(['run' => $r->id])
                        ->icon('bs.shield-exclamation')),
            ])->title('Все результаты с эл. почтой (модерация и цензура)'),

            Layout::modal('censorModal', Layout::rows([
                Input::make('run.censored_label')
                    ->title('Цензурированная подпись в лидерборде')
                    ->placeholder('Оставьте пустым для стандартного маскирования email')
                    ->maxlength(120)
                    ->help('Если заполнено, в Топ-50 вместо маскированного email / ника выводится эта строка.'),

                CheckBox::make('run.is_hidden')
                    ->title('Скрыть запись из публичной таблицы лидеров')
                    ->sendTrueOrFalse(),
            ]))
                ->title('Модерация записи')
                ->applyButton('Сохранить')
                ->async('asyncLoadRun'),
        ];
    }

    public function asyncLoadRun(GameRun $run): iterable
    {
        return ['run' => $run];
    }

    public function saveModeration(GameRun $run, Request $request, JavaBackendClient $javaClient): void
    {
        $data = $request->validate([
            'run.censored_label' => ['nullable', 'string', 'max:120'],
            'run.is_hidden' => ['boolean'],
        ])['run'];

        $label = isset($data['censored_label']) ? trim((string) $data['censored_label']) : '';
        $run->censored_label = $label !== '' ? $label : null;
        $run->is_hidden = (bool) ($data['is_hidden'] ?? false);
        $run->save();

        $javaClient->rebuildLeaderboard(true);
        Toast::info("Запись #{$run->id} обновлена и витрина пересчитана.");
    }

    public function rebuildWithDelay(JavaBackendClient $javaClient): void
    {
        $res = $javaClient->rebuildLeaderboard(true);
        Toast::info($res['ok'] ? 'Витрина Топ-50 пересчитана (с отсрочкой 1 день).' : 'Не удалось связаться с Java API.');
    }

    public function rebuildImmediate(JavaBackendClient $javaClient): void
    {
        $res = $javaClient->rebuildLeaderboard(false);
        Toast::info($res['ok'] ? 'Витрина Топ-50 немедленно обновлена.' : 'Не удалось связаться с Java API.');
    }
}
