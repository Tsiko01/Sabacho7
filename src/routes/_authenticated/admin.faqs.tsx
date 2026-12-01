import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, HelpCircle, Loader2, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState, PageHeader } from "@/components/admin/kit";
import { LanguageTabs } from "@/components/admin/LanguageTabs";
import { ADMIN_LANGS, langKey, type AdminLang } from "@/lib/admin/langs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/faqs")({
  component: FaqsAdmin,
});

type Faq = {
  id: string;
  question: string;
  question_ka: string | null;
  question_ru: string | null;
  question_uk: string | null;
  answer: string;
  answer_ka: string | null;
  answer_ru: string | null;
  answer_uk: string | null;
  sort_order: number;
  active: boolean;
};
type Draft = Omit<Faq, "id"> & { id?: string };
const EMPTY: Draft = {
  question: "",
  question_ka: "",
  question_ru: "",
  question_uk: "",
  answer: "",
  answer_ka: "",
  answer_ru: "",
  answer_uk: "",
  sort_order: 0,
  active: true,
};
const field = (f: Draft, base: "question" | "answer", l: AdminLang) =>
  ((f as Record<string, unknown>)[langKey(base, l)] as string | null) ?? "";
const translated = (f: Draft, l: AdminLang) =>
  !!field(f, "question", l).trim() && !!field(f, "answer", l).trim();

function FaqsAdmin() {
  const qc = useQueryClient();
  const { data, isPending } = useQuery({
    queryKey: ["admin-faqs"],
    queryFn: async () => {
      const { data, error } = await supabase.from("faqs").select("*").order("sort_order");
      if (error) throw error;
      return (data ?? []) as unknown as Faq[];
    },
  });
  const items = data ?? [];
  const [editing, setEditing] = useState<Draft | null>(null);
  const [askDelete, setAskDelete] = useState<Faq | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-faqs"] });
    qc.invalidateQueries({ queryKey: ["faqs"] });
  };

  const save = useMutation({
    mutationFn: async (d: Draft) => {
      const { id, ...row } = d;
      const { error } = id
        ? await supabase.from("faqs").update(row).eq("id", id)
        : await supabase.from("faqs").insert(row);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("FAQ saved");
      setEditing(null);
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const patch = useMutation({
    mutationFn: async (rows: { id: string; changes: Partial<Faq> }[]) => {
      for (const r of rows) {
        const { error } = await supabase.from("faqs").update(r.changes).eq("id", r.id);
        if (error) throw error;
      }
    },
    onSuccess: refresh,
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("faqs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("FAQ deleted");
      setAskDelete(null);
      refresh();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const move = (i: number, dir: -1 | 1) => {
    const a = items[i];
    const b = items[i + dir];
    if (!a || !b) return;
    const ao = a.sort_order === b.sort_order ? i : a.sort_order;
    const bo = a.sort_order === b.sort_order ? i + dir : b.sort_order;
    patch.mutate([
      { id: a.id, changes: { sort_order: bo } },
      { id: b.id, changes: { sort_order: ao } },
    ]);
  };

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="FAQ"
        description="Questions and answers on the homepage, in Georgian, English, Russian and Ukrainian."
        actions={
          <Button
            size="sm"
            onClick={() =>
              setEditing({ ...EMPTY, sort_order: (items.at(-1)?.sort_order ?? 0) + 1 })
            }
          >
            <Plus aria-hidden="true" /> New question
          </Button>
        }
      />
      {isPending ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 w-full bg-muted" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<HelpCircle />}
          title="No questions yet"
          description="Add the questions guests ask most often."
          action={
            <Button size="sm" onClick={() => setEditing({ ...EMPTY, sort_order: 1 })}>
              <Plus /> New question
            </Button>
          }
        />
      ) : (
        <ul className="admin-rise divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/80">
          {items.map((f, i) => (
            <li
              key={f.id}
              className={cn("flex items-center gap-3 px-4 py-3", !f.active && "opacity-60")}
            >
              <div className="flex flex-col">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={i === 0 || patch.isPending}
                  onClick={() => move(i, -1)}
                  aria-label="Move up"
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  disabled={i === items.length - 1 || patch.isPending}
                  onClick={() => move(i, 1)}
                  aria-label="Move down"
                >
                  <ArrowDown />
                </Button>
              </div>
              <button
                type="button"
                onClick={() => setEditing(f)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="truncate text-sm font-medium">
                  {f.question || "(no English question)"}
                </div>
                <div className="truncate text-xs text-muted-foreground">{f.answer}</div>
              </button>
              <div className="hidden items-center gap-1 sm:flex" aria-label="Translations">
                {ADMIN_LANGS.map((l) => (
                  <Tooltip key={l.code}>
                    <TooltipTrigger asChild>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-medium",
                          translated(f, l.code)
                            ? "bg-[var(--admin-success)]/12 text-[var(--admin-success)]"
                            : "bg-muted text-muted-foreground/60",
                        )}
                      >
                        {l.short}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="border border-border bg-popover text-popover-foreground">
                      {l.label}:{" "}
                      {translated(f, l.code) ? "translated" : "missing — English is shown"}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
              <Switch
                checked={f.active}
                onCheckedChange={(v) => patch.mutate([{ id: f.id, changes: { active: v } }])}
                aria-label={f.active ? "Visible — hide" : "Hidden — show"}
              />
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => setEditing(f)}
                aria-label="Edit"
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-destructive hover:bg-destructive/10"
                onClick={() => setAskDelete(f)}
                aria-label="Delete"
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <FaqSheet
        draft={editing}
        onClose={() => setEditing(null)}
        onSave={(d) => save.mutate(d)}
        saving={save.isPending}
      />

      <AlertDialog open={!!askDelete} onOpenChange={(o) => !o && setAskDelete(null)}>
        <AlertDialogContent className="border-border bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this question?</AlertDialogTitle>
            <AlertDialogDescription>
              “{askDelete?.question}” and all its translations will be removed from the website.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (askDelete) del.mutate(askDelete.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {del.isPending && <Loader2 className="animate-spin" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function FaqSheet({
  draft,
  onClose,
  onSave,
  saving,
}: {
  draft: Draft | null;
  onClose: () => void;
  onSave: (d: Draft) => void;
  saving: boolean;
}) {
  const [form, setForm] = useState<Draft | null>(draft);
  const [lang, setLang] = useState<AdminLang>("en");
  const [lastDraft, setLastDraft] = useState(draft);
  if (draft !== lastDraft) {
    setLastDraft(draft);
    setForm(draft);
    setLang("en");
  }
  const progress = form
    ? (Object.fromEntries(
        ADMIN_LANGS.map((l) => [
          l.code,
          [
            Number(!!field(form, "question", l.code).trim()) +
              Number(!!field(form, "answer", l.code).trim()),
            2,
          ],
        ]),
      ) as Record<AdminLang, [number, number]>)
    : undefined;
  const set = (base: "question" | "answer", v: string) =>
    setForm((f) => (f ? { ...f, [langKey(base, lang)]: v } : f));
  return (
    <Sheet open={!!draft} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto border-border bg-background sm:max-w-xl">
        {form && (
          <>
            <SheetHeader className="text-left">
              <SheetTitle>{form.id ? "Edit question" : "New question"}</SheetTitle>
              <SheetDescription>
                Each language is edited separately — switching tabs never overwrites another
                language.
              </SheetDescription>
            </SheetHeader>
            <div className="mt-5 space-y-4">
              <LanguageTabs value={lang} onChange={setLang} progress={progress} />
              <div className="space-y-1.5">
                <Label htmlFor="faq-q" className="text-xs text-muted-foreground">
                  Question · {lang.toUpperCase()}
                </Label>
                <Input
                  id="faq-q"
                  value={field(form, "question", lang)}
                  onChange={(e) => set("question", e.target.value)}
                  placeholder={
                    lang === "en" ? "e.g. How do I book a tasting?" : form.question || "Translation"
                  }
                  className="border-border bg-background/40"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="faq-a" className="text-xs text-muted-foreground">
                  Answer · {lang.toUpperCase()}
                </Label>
                <Textarea
                  id="faq-a"
                  value={field(form, "answer", lang)}
                  onChange={(e) => set("answer", e.target.value)}
                  placeholder={lang === "en" ? "Answer" : form.answer || "Translation"}
                  className="min-h-40 border-border bg-background/40"
                />
              </div>
              {lang !== "en" && (
                <p className="text-xs text-muted-foreground">
                  If left empty, visitors using this language see the English text.
                </p>
              )}
              <div className="flex items-center justify-between rounded-lg border border-border bg-card/60 px-4 py-3">
                <Label htmlFor="faq-active" className="text-sm">
                  Visible on the website
                </Label>
                <Switch
                  id="faq-active"
                  checked={form.active}
                  onCheckedChange={(v) => setForm({ ...form, active: v })}
                />
              </div>
            </div>
            <SheetFooter className="mt-6 gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={() => onSave(form)}
                disabled={saving || !form.question.trim() || !form.answer.trim()}
                title={
                  !form.question.trim() || !form.answer.trim()
                    ? "The English question and answer are required"
                    : undefined
                }
              >
                {saving ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Save aria-hidden="true" />
                )}{" "}
                Save
              </Button>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
