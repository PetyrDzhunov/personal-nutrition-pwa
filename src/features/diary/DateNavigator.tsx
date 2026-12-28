import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge, Button, Field, Input, Panel } from "../../components/ui";
import { formatDisplayDate, formatLongIso, shiftIsoDate, todayIso } from "../../lib/dates";
import { isValidIsoDate } from "./logic";

type DateNavigatorProps = {
  date: string;
  onSelectDate: (date: string) => void;
};

export function DateNavigator({ date, onSelectDate }: DateNavigatorProps) {
  const isToday = date === todayIso();

  return (
    <Panel>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">
              Избран ден
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="font-display text-3xl leading-none">{formatDisplayDate(date)}</h2>
              {isToday ? <Badge tone="forest">Днес</Badge> : null}
            </div>
            <p className="mt-2 text-sm text-ink/55">{formatLongIso(date)}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => onSelectDate(shiftIsoDate(date, -1))}
              aria-label="Предишен ден"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              Предишен
            </Button>
            <Button
              variant={isToday ? "secondary" : "sun"}
              onClick={() => onSelectDate(todayIso())}
            >
              Днес
            </Button>
            <Button
              variant="secondary"
              onClick={() => onSelectDate(shiftIsoDate(date, 1))}
              aria-label="Следващ ден"
            >
              Следващ
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <Field label="Избери дата" hint="Датата е във формат ДД.ММ.ГГГГ." className="sm:max-w-xs">
          <Input
            type="date"
            value={date}
            onChange={(event) => {
              const value = event.target.value;
              if (isValidIsoDate(value)) {
                onSelectDate(value);
              }
            }}
          />
        </Field>
      </div>
    </Panel>
  );
}
