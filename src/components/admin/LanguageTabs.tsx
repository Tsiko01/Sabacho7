import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { ADMIN_LANGS, type AdminLang } from "@/lib/admin/langs";

/** Language switcher with per-language completeness (filled / total). */
export function LanguageTabs({
  value,
  onChange,
  progress,
  className,
}: {
  value: AdminLang;
  onChange: (l: AdminLang) => void;
  progress?: Record<AdminLang, [number, number]>;
  className?: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as AdminLang)} className={className}>
      <TabsList className="h-9 bg-muted/60">
        {ADMIN_LANGS.map((l) => {
          const [done, total] = progress?.[l.code] ?? [0, 0];
          const complete = total > 0 && done === total;
          return (
            <TabsTrigger
              key={l.code}
              value={l.code}
              className="gap-1.5 text-xs"
              title={progress ? `${done} of ${total} fields translated` : undefined}
            >
              <span className="hidden sm:inline">{l.label}</span>
              <span className="sm:hidden">{l.short}</span>
              {progress && (
                <span
                  className={cn(
                    "rounded px-1 text-[10px] tabular-nums",
                    complete ? "text-[var(--admin-success)]" : "text-[var(--admin-warning)]",
                  )}
                >
                  {done}/{total}
                </span>
              )}
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );
}
