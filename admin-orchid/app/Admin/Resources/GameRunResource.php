<?php

declare(strict_types=1);

namespace App\Admin\Resources;

use App\Models\GameRun;
use App\Models\GameRunYear;
use App\Services\EmailMasker;
use App\Services\JavaBackendClient;
use Dskripchenko\LaravelAdmin\Action\Button;
use Dskripchenko\LaravelAdmin\Action\ModalAction;
use Dskripchenko\LaravelAdmin\Field\Input;
use Dskripchenko\LaravelAdmin\Field\Switcher;
use Dskripchenko\LaravelAdmin\Filter\InputFilter;
use Dskripchenko\LaravelAdmin\Filter\OptionsFilter;
use Dskripchenko\LaravelAdmin\Filter\SwitcherFilter;
use Dskripchenko\LaravelAdmin\Infolist\BadgeEntry;
use Dskripchenko\LaravelAdmin\Infolist\RepeatableEntry;
use Dskripchenko\LaravelAdmin\Infolist\TextEntry;
use Dskripchenko\LaravelAdmin\Resource\Resource;
use Dskripchenko\LaravelAdmin\Table\TableColumn;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

final class GameRunResource extends Resource
{
    public static string $model = GameRun::class;

    public static string $icon = 'gauge';

    public static function slug(): string
    {
        return 'game-runs';
    }

    public static function label(): string
    {
        return 'Заезды игроков';
    }

    public static function permission(): string
    {
        return 'admin.doroga.runs';
    }

    public function rowOpen(): string
    {
        return 'drawer';
    }

    public function fields(): array
    {
        return [];
    }

    public function defaultOrder(): array
    {
        return [['column' => 'id', 'direction' => 'desc']];
    }

    public function exportable(): array
    {
        return ['csv'];
    }

    public function scopes(): array
    {
        return [
            'with_email' => static fn (Builder $q): Builder => $q
                ->whereNotNull('email_normalized')
                ->whereNotNull('duration_ms')
                ->where('duration_ms', '>', 0)
                ->reorder()
                ->orderByDesc('duration_ms')
                ->orderBy('id'),
        ];
    }

    public function recordTitle(Model $row): string
    {
        return '#'.$row->getKey();
    }

    public function searchableFields(): array
    {
        return ['email_raw', 'session_cookie', 'censored_label'];
    }

    public function columns(): array
    {
        return [
            TableColumn::make('id')
                ->label('#')
                ->sort()
                ->align('right'),

            TableColumn::make('started_at')
                ->label('Старт (МСК)')
                ->sort()
                ->format(static fn ($v): string => self::formatMsk($v)),

            TableColumn::make('email_raw')
                ->label('Эл. почта')
                ->search()
                ->format(static fn ($v): string => $v
                    ? "{$v} (".EmailMasker::mask((string) $v).')'
                    : 'Аноним'),

            TableColumn::make('censored_label')
                ->label('Публичное имя')
                ->format(static fn ($v, array $row): string => ($v !== null && $v !== '')
                    ? "[Цензура] {$v}"
                    : (! empty($row['email_raw']) ? EmailMasker::mask((string) $row['email_raw']) : '—')),

            TableColumn::make('session_cookie')
                ->label('Session Cookie')
                ->search()
                ->copyable()
                ->format(static fn ($v): string => $v ? mb_substr((string) $v, 0, 12).'…' : '—'),

            TableColumn::make('days_in_route')
                ->label('Дней')
                ->sort()
                ->align('right'),

            TableColumn::make('crashes_total')
                ->label('ДТП (винов.)')
                ->sort()
                ->align('right')
                ->format(static fn ($v, array $row): string => (int) $v.' ('.((int) ($row['at_fault_crashes'] ?? 0)).')'),

            TableColumn::make('kbm_start_class')
                ->label('КБМ')
                ->format(static fn ($v, array $row): string => ($v ?: '3').' → '.($row['kbm_end_class'] ?: '3')),

            TableColumn::make('avg_speed_kmh')
                ->label('Ср. скорость')
                ->sort()
                ->align('right')
                ->format(static fn ($v): string => number_format((float) $v, 1, ',', ' ').' км/ч'),

            TableColumn::make('coins_collected')
                ->label('Монеты')
                ->sort()
                ->align('right'),

            TableColumn::make('end_reason')
                ->label('Финиш')
                ->format(static fn ($v, array $row): string => match ($v) {
                    'wreck' => 'Машина разбита',
                    'total' => 'Тотал',
                    'charge' => 'Батарея разряжена',
                    'arrest' => 'Арест 15 суток',
                    'quit' => 'Завершил сам',
                    default => ! empty($row['finished_at']) ? (string) ($v ?: 'Завершён') : 'В процессе',
                })
                ->asBadge([
                    'Машина разбита' => 'danger',
                    'Тотал' => 'danger',
                    'Арест 15 суток' => 'danger',
                    'Батарея разряжена' => 'warning',
                    'Завершил сам' => 'neutral',
                    'В процессе' => 'info',
                ]),

            TableColumn::make('is_hidden')
                ->label('Лидерборд')
                ->format(static fn ($v): string => $v ? 'Скрыт' : 'Активен')
                ->asBadge([
                    'Скрыт' => 'danger',
                    'Активен' => 'success',
                ]),
        ];
    }

    public function filters(): array
    {
        return [
            InputFilter::for('email_raw')->label('Эл. почта'),
            InputFilter::for('session_cookie')->label('Session Cookie'),
            OptionsFilter::for('end_reason')
                ->label('Причина завершения')
                ->options([
                    'wreck' => 'Машина разбита',
                    'total' => 'Тотал',
                    'charge' => 'Батарея разряжена',
                    'arrest' => 'Арест 15 суток',
                    'quit' => 'Завершил сам',
                ]),
            SwitcherFilter::for('is_hidden')->label('Скрыт из лидерборда'),
        ];
    }

    public function actions(): array
    {
        return [
            ModalAction::make('Цензурировать')
                ->withName('moderate')
                ->icon('shield-alert')
                ->method('moderate')
                ->position(['row'])
                ->permission(self::permission().'.update')
                ->modalTitle('Модерация записи')
                ->submitLabel('Сохранить')
                ->fields([
                    Input::make('censored_label')
                        ->title('Цензурированная подпись в лидерборде')
                        ->placeholder('Оставьте пустым для стандартного маскирования email')
                        ->counter(120)
                        ->rules(['nullable', 'string', 'max:120'])
                        ->help('Если заполнено, в Топ-50 вместо маскированного email выводится эта строка.'),

                    Switcher::make('is_hidden')
                        ->title('Скрыть запись из публичной таблицы лидеров')
                        ->labels('Скрыт', 'Активен'),
                ]),

            Button::make('Снять цензуру')
                ->withName('clear-moderation')
                ->icon('shield-check')
                ->method('clearModeration')
                ->position(['row'])
                ->permission(self::permission().'.update')
                ->confirm('Сбросить цензуру и вернуть запись в публичный лидерборд?'),
        ];
    }

    /**
     * @param  list<int|string>  $ids
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function moderate(array $ids, array $payload = []): array
    {
        $label = isset($payload['censored_label']) ? trim((string) $payload['censored_label']) : '';
        $isHidden = (bool) ($payload['is_hidden'] ?? false);

        $affected = GameRun::query()
            ->whereIn('id', $ids)
            ->update([
                'censored_label' => $label !== '' ? $label : null,
                'is_hidden' => $isHidden,
            ]);

        app(JavaBackendClient::class)->rebuildLeaderboard(true);

        return [
            'affected' => $affected,
            'message' => 'Запись обновлена, витрина Топ-50 пересчитана.',
        ];
    }

    /**
     * @param  list<int|string>  $ids
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function clearModeration(array $ids, array $payload = []): array
    {
        $affected = GameRun::query()
            ->whereIn('id', $ids)
            ->update([
                'censored_label' => null,
                'is_hidden' => false,
            ]);

        app(JavaBackendClient::class)->rebuildLeaderboard(true);

        return [
            'affected' => $affected,
            'message' => 'Цензура снята, витрина Топ-50 пересчитана.',
        ];
    }

    public function transformRecord(Model $record): array
    {
        /** @var GameRun $run */
        $run = $record;
        $run->load('years');

        $linkedRuns = GameRun::query()
            ->where('id', '!=', $run->id)
            ->where(static function (Builder $q) use ($run): void {
                $q->where('session_cookie', $run->session_cookie);
                if ($run->email_normalized) {
                    $q->orWhere('email_normalized', $run->email_normalized);
                }
            })
            ->orderByDesc('id')
            ->limit(25)
            ->get();

        $base = $run->toArray();

        $base['started_at_msk'] = self::formatMsk($run->started_at);
        $base['finished_at_msk'] = self::formatMsk($run->finished_at);
        $base['email_display'] = $run->email_raw
            ? "{$run->email_raw} (".EmailMasker::mask($run->email_raw).')'
            : 'Не указана';
        $base['censored_display'] = $run->censored_label ?: 'Нет';
        $base['visibility_label'] = $run->is_hidden ? 'Скрыт' : 'Активен';
        $base['crashes_display'] = "{$run->crashes_total} / {$run->at_fault_crashes}";
        $base['kbm_display'] = 'Класс '.($run->kbm_start_class ?: '3').' → '.($run->kbm_end_class ?: '3');
        $base['avg_speed_display'] = number_format((float) $run->avg_speed_kmh, 1, ',', ' ').' км/ч';
        $base['end_reason_label'] = self::endReasonLabel($run->end_reason, $run->finished_at !== null);

        $base['years_list'] = $run->years->map(static fn (GameRunYear $y): array => [
            'year_no' => "Год {$y->year_no}",
            'osago' => $y->had_osago ? "Да ({$y->osago_price} мон.)" : 'Нет',
            'kasko' => $y->had_kasko
                ? "Да ({$y->kasko_price} мон.".($y->kasko_aggregate_limit ? ", лимит {$y->kasko_limit_coins}" : '').')'
                : 'Нет',
            'crashes' => "{$y->crashes} ({$y->at_fault_crashes})",
            'kbm' => ($y->kbm_class_start ?: '—').' → '.($y->kbm_class_end ?: '—'),
            'avg_speed' => number_format((float) $y->avg_speed_kmh, 1, ',', ' ').' км/ч',
            'coins' => (string) $y->coins_collected,
        ])->values()->all();

        $base['linked_runs_list'] = $linkedRuns->map(static fn (GameRun $r): array => [
            'run_id' => "#{$r->id}",
            'started_at' => self::formatMsk($r->started_at),
            'days' => (string) $r->days_in_route,
            'crashes' => (string) $r->crashes_total,
            'coins' => (string) $r->coins_collected,
            'end_reason' => self::endReasonLabel($r->end_reason, $r->finished_at !== null),
        ])->values()->all();

        return $base;
    }

    public function infolist(): array
    {
        return [
            TextEntry::make('id')->label('ID заезда'),
            TextEntry::make('session_cookie')->label('Session Cookie')->copyable(),
            TextEntry::make('email_display')->label('Эл. почта (полная / маска)'),
            TextEntry::make('censored_display')->label('Цензура в лидерборде'),
            BadgeEntry::make('visibility_label')
                ->label('Статус в лидерборде')
                ->colors(['Скрыт' => 'danger', 'Активен' => 'success']),
            TextEntry::make('started_at_msk')->label('Старт (МСК)'),
            TextEntry::make('finished_at_msk')->label('Финиш (МСК)'),
            TextEntry::make('days_in_route')->label('Дней в пути'),
            TextEntry::make('crashes_display')->label('ДТП (всего / по вине игрока)'),
            TextEntry::make('kbm_display')->label('КБМ за заезд'),
            TextEntry::make('avg_speed_display')->label('Средняя скорость'),
            TextEntry::make('coins_collected')->label('Собрано монет'),
            TextEntry::make('end_reason_label')->label('Причина завершения'),

            RepeatableEntry::make('years_list')
                ->label('Статистика полисов и телеметрия по годам')
                ->layout('columns')
                ->entries([
                    TextEntry::make('year_no')->label('Год'),
                    TextEntry::make('osago')->label('ОСАГО'),
                    TextEntry::make('kasko')->label('Каско'),
                    TextEntry::make('crashes')->label('ДТП (винов.)'),
                    TextEntry::make('kbm')->label('КБМ'),
                    TextEntry::make('avg_speed')->label('Ср. скорость'),
                    TextEntry::make('coins')->label('Монет'),
                ]),

            RepeatableEntry::make('linked_runs_list')
                ->label('Другие заезды этого игрока (склейка по cookie / email)')
                ->layout('columns')
                ->entries([
                    TextEntry::make('run_id')->label('Заезд'),
                    TextEntry::make('started_at')->label('Старт (МСК)'),
                    TextEntry::make('days')->label('Дней'),
                    TextEntry::make('crashes')->label('ДТП'),
                    TextEntry::make('coins')->label('Монет'),
                    TextEntry::make('end_reason')->label('Финиш'),
                ]),
        ];
    }

    private static function formatMsk(mixed $value): string
    {
        if (! $value) {
            return '—';
        }

        return Carbon::parse((string) $value)->timezone('Europe/Moscow')->format('d.m.Y H:i');
    }

    private static function endReasonLabel(?string $reason, bool $finished): string
    {
        return match ($reason) {
            'wreck' => 'Машина разбита',
            'total' => 'Тотал',
            'charge' => 'Батарея разряжена',
            'arrest' => 'Арест 15 суток',
            'quit' => 'Завершил сам',
            default => $finished ? ($reason ?: 'Завершён') : 'В процессе',
        };
    }
}
