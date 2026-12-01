import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import type { DateRange as DayPickerRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  customRange,
  presetRange,
  PRESET_LABEL,
  type DateRange,
  type RangePreset,
} from "@/lib/admin/analytics";
import { cn } from "@/lib/utils";

const PRESETS: Exclude<RangePreset, "custom">[] = ["today", "7d", "30d", "90d"];
const short = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function DateRangePicker({
  value,
  onChange,
  className,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DayPickerRange | undefined>(undefined);
  const lastDay = new Date(value.to.getTime() - 86400000);
  const label =
    value.preset === "custom"
      ? `${short(value.from)} – ${short(lastDay)}`
      : PRESET_LABEL[value.preset];

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div
        className="hidden items-center rounded-lg border border-border bg-card/60 p-0.5 lg:flex"
        role="group"
        aria-label="Date range"
      >
        {PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(presetRange(p))}
            aria-pressed={value.preset === p}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              value.preset === p
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {p === "today" ? "Today" : p.toUpperCase()}
          </button>
        ))}
      </div>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o)
            setDraft(value.preset === "custom" ? { from: value.from, to: lastDay } : undefined);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-2 border-border bg-card/60 text-xs font-medium"
          >
            <CalendarDays aria-hidden="true" />
            <span className="lg:hidden">{label}</span>
            <span className="hidden lg:inline">{value.preset === "custom" ? label : "Custom"}</span>
            <ChevronDown className="opacity-60" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto border-border bg-popover p-0">
          <div className="flex flex-col sm:flex-row">
            <div className="flex gap-1 border-b border-border p-2 sm:flex-col sm:border-b-0 sm:border-r">
              {PRESETS.map((p) => (
                <Button
                  key={p}
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "justify-start text-xs",
                    value.preset === p && "bg-accent text-foreground",
                  )}
                  onClick={() => {
                    onChange(presetRange(p));
                    setOpen(false);
                  }}
                >
                  {PRESET_LABEL[p]}
                </Button>
              ))}
            </div>
            <div className="p-2">
              <Calendar
                mode="range"
                numberOfMonths={2}
                selected={draft}
                onSelect={setDraft}
                defaultMonth={
                  draft?.from ?? new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)
                }
                disabled={{ after: new Date() }}
                className="bg-transparent"
              />
              <div className="flex items-center justify-end gap-2 border-t border-border px-2 pt-2">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  disabled={!draft?.from}
                  onClick={() => {
                    if (!draft?.from) return;
                    onChange(customRange(draft.from, draft.to ?? draft.from));
                    setOpen(false);
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
