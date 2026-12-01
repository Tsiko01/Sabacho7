import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ExternalLink, Info, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader, Panel } from "@/components/admin/kit";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/admin/notice")({
  component: NoticeAdmin,
});

type Notice = { active?: boolean; title?: string; body?: string };

function NoticeAdmin() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const { data, isPending } = useQuery({
    queryKey: ["site_content_admin", "restoration"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("site_content")
        .select("value")
        .eq("key", "restoration")
        .maybeSingle();
      if (error) throw error;
      return (data?.value as Notice) ?? {};
    },
  });
  const [n, setN] = useState<Notice>({});
  useEffect(() => {
    if (data) setN(data);
  }, [data]);
  const dirty = useMemo(() => JSON.stringify(n) !== JSON.stringify(data ?? {}), [n, data]);
  const active = n.active !== false;

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("site_content")
        .upsert({ key: "restoration", value: n as unknown as Json }, { onConflict: "key" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["site_content", "restoration"] });
      qc.invalidateQueries({ queryKey: ["site_content_admin", "restoration"] });
      toast.success("Contact notice saved");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="Contact notice"
        description="The highlighted announcement at the top of the Contact page (for example, the restoration notice)."
        actions={
          <>
            <Button asChild variant="outline" size="sm" className="border-border bg-card/60">
              <a href="/contact" target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden="true" /> View page
              </a>
            </Button>
            <Button size="sm" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
              {save.isPending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Save aria-hidden="true" />
              )}{" "}
              Save
            </Button>
          </>
        }
      />
      {isPending ? (
        <Skeleton className="h-64 w-full bg-muted" />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Notice" description="Shown to visitors in every language">
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-border bg-background/30 px-4 py-3">
                <div>
                  <Label htmlFor="notice-active" className="text-sm">
                    Show on the Contact page
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {active ? "Visible to visitors" : "Hidden"}
                  </p>
                </div>
                <Switch
                  id="notice-active"
                  checked={active}
                  onCheckedChange={(v) => setN((x) => ({ ...x, active: v }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notice-title" className="text-xs text-muted-foreground">
                  Title
                </Label>
                <Input
                  id="notice-title"
                  value={n.title ?? ""}
                  onChange={(e) => setN((x) => ({ ...x, title: e.target.value }))}
                  placeholder={t("restoration.title")}
                  className="border-border bg-background/40"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notice-body" className="text-xs text-muted-foreground">
                  Message
                </Label>
                <Textarea
                  id="notice-body"
                  value={n.body ?? ""}
                  onChange={(e) => setN((x) => ({ ...x, body: e.target.value }))}
                  placeholder={t("restoration.body")}
                  className="min-h-32 border-border bg-background/40"
                />
              </div>
              <p className="flex items-start gap-2 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Leave the title and message empty to use the built-in text, which is already
                translated into Georgian, English, Russian and Ukrainian. Text typed here is shown
                as-is in every language.
              </p>
            </div>
          </Panel>
          <Panel title="Preview" description="Approximately how it appears on the website">
            {active ? (
              <div className="rounded-xl border border-primary/40 bg-gradient-to-br from-primary/15 via-background to-background p-5">
                <div className="flex gap-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-primary/40 bg-primary/15 text-primary">
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.3em] text-primary">
                      {t("restoration.eyebrow")}
                    </div>
                    <div className="mt-1 text-lg font-medium">
                      {n.title || t("restoration.title")}
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {n.body || t("restoration.body")}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                The notice is hidden — visitors will not see it.
              </p>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
