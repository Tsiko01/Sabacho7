import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  ImageOff,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import { PageHeader, Panel } from "@/components/admin/kit";
import { LanguageTabs } from "@/components/admin/LanguageTabs";
import { ADMIN_LANGS, langKey, type AdminLang } from "@/lib/admin/langs";
import { GalleryPicker } from "@/components/admin/GalleryPicker";
import { resolveImage } from "@/lib/images";
import { IMAGES } from "@/lib/assets";

export const Route = createFileRoute("/_authenticated/admin/about")({
  component: AboutAdmin,
});

type Host = { name: string; role: string; bio: string; image?: string };
type About = Record<string, unknown> & { hosts?: Host[] };

/** Translatable text fields on the public About page (+ `_ka/_ru/_uk` variants). */
const SECTIONS: {
  title: string;
  description: string;
  fields: { key: string; label: string; long?: boolean }[];
  image?: { key: string; fallback: string };
}[] = [
  {
    title: "Hero",
    description: "Large banner at the top of the page",
    fields: [
      { key: "hero_title", label: "Title" },
      { key: "hero_subtitle", label: "Subtitle", long: true },
    ],
    image: { key: "hero_image", fallback: IMAGES.gazeboNight },
  },
  {
    title: "Owner",
    description: "Shown first in “The people”",
    fields: [
      { key: "owner_name", label: "Name" },
      { key: "owner_role", label: "Role" },
      { key: "owner_bio", label: "Biography", long: true },
    ],
    image: { key: "owner_image", fallback: "" },
  },
  {
    title: "The marani",
    description: "Section about the wine cellar",
    fields: [
      { key: "marani_title", label: "Title" },
      { key: "marani_body", label: "Text", long: true },
    ],
    image: { key: "marani_image", fallback: IMAGES.cellarBottles },
  },
  {
    title: "The village",
    description: "Section about Sabacho village",
    fields: [
      { key: "village_title", label: "Title" },
      { key: "village_body", label: "Text", long: true },
    ],
    image: { key: "village_image", fallback: IMAGES.gardenPath },
  },
  {
    title: "Closing call to action",
    description: "Final section with the booking button",
    fields: [
      { key: "cta_title", label: "Title" },
      { key: "cta_body", label: "Text", long: true },
    ],
  },
];
const TEXT_KEYS = SECTIONS.flatMap((s) => s.fields.map((f) => f.key));
const str = (v: unknown) => (typeof v === "string" ? v : "");

function AboutAdmin() {
  const qc = useQueryClient();
  const { data, isPending } = useQuery({
    queryKey: ["site_content_admin", "about_page"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("site_content")
        .select("value")
        .eq("key", "about_page")
        .maybeSingle();
      if (error) throw error;
      return (data?.value as About) ?? {};
    },
  });
  const [about, setAbout] = useState<About>({});
  const [lang, setLang] = useState<AdminLang>("en");
  useEffect(() => {
    if (data) setAbout(data);
  }, [data]);
  const dirty = useMemo(() => JSON.stringify(about) !== JSON.stringify(data ?? {}), [about, data]);

  const progress = useMemo(
    () =>
      Object.fromEntries(
        ADMIN_LANGS.map((l) => [
          l.code,
          [TEXT_KEYS.filter((k) => str(about[langKey(k, l.code)]).trim()).length, TEXT_KEYS.length],
        ]),
      ) as Record<AdminLang, [number, number]>,
    [about],
  );

  const save = useMutation({
    // The whole stored object is written back, so other languages and fields are never lost.
    mutationFn: async () => {
      const { error } = await supabase
        .from("site_content")
        .upsert({ key: "about_page", value: about as unknown as Json }, { onConflict: "key" });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["site_content", "about_page"] });
      qc.invalidateQueries({ queryKey: ["site_content_admin", "about_page"] });
      toast.success("About page saved", { description: "Changes are live on the website." });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const set = (k: string, v: unknown) => setAbout((a) => ({ ...a, [k]: v }));
  const hosts = about.hosts ?? [];
  const setHost = (i: number, patch: Partial<Host>) =>
    set(
      "hosts",
      hosts.map((h, j) => (j === i ? { ...h, ...patch } : h)),
    );

  return (
    <>
      <PageHeader
        eyebrow="Content"
        title="About page"
        description="The story, people and photos on the public About page, in all four languages. Empty fields use the built-in text."
        actions={
          <Button asChild variant="outline" size="sm" className="border-border bg-card/60">
            <a href="/about" target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" /> View page
            </a>
          </Button>
        }
      />
      {isPending ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-48 w-full bg-muted" />
          ))}
        </div>
      ) : (
        <div className="space-y-4 pb-24">
          <div className="admin-rise sticky top-14 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/85 px-3 py-2 backdrop-blur-md">
            <span className="text-xs text-muted-foreground">Editing language</span>
            <LanguageTabs value={lang} onChange={setLang} progress={progress} />
          </div>

          {SECTIONS.map((s) => (
            <Panel key={s.title} title={s.title} description={s.description}>
              <div className={s.image ? "grid gap-5 lg:grid-cols-[1fr_240px]" : ""}>
                <div className="space-y-4">
                  {s.fields.map((f) => {
                    const k = langKey(f.key, lang);
                    const fallback =
                      lang === "en" ? "Built-in text" : str(about[f.key]) || "Built-in text";
                    const Field = f.long ? Textarea : Input;
                    return (
                      <div key={f.key} className="space-y-1.5">
                        <Label
                          htmlFor={k}
                          className="flex items-center justify-between text-xs text-muted-foreground"
                        >
                          <span>
                            {f.label}{" "}
                            <span className="uppercase text-muted-foreground/60">· {lang}</span>
                          </span>
                          {!str(about[k]).trim() && (
                            <span className="text-[10.5px] text-[var(--admin-warning)]">
                              Not translated — falls back
                            </span>
                          )}
                        </Label>
                        <Field
                          id={k}
                          value={str(about[k])}
                          onChange={(e) => set(k, e.target.value)}
                          placeholder={fallback}
                          className={
                            f.long
                              ? "min-h-24 border-border bg-background/40"
                              : "border-border bg-background/40"
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                {s.image && (
                  <ImageField
                    value={str(about[s.image.key])}
                    fallback={s.image.fallback}
                    onChange={(v) => set(s.image!.key, v)}
                  />
                )}
              </div>
            </Panel>
          ))}

          <Panel
            title="Hosts"
            description="Additional people shown under “The people” (same text in every language)"
            actions={
              <Button
                variant="outline"
                size="sm"
                className="border-border"
                onClick={() => set("hosts", [...hosts, { name: "", role: "", bio: "", image: "" }])}
              >
                <Plus aria-hidden="true" /> Add host
              </Button>
            }
          >
            {hosts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hosts yet.</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {hosts.map((h, i) => (
                  <div
                    key={i}
                    className="space-y-3 rounded-lg border border-border bg-background/30 p-4"
                  >
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-muted">
                        {h.image ? (
                          <img
                            src={resolveImage(h.image)?.src}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <UserRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </span>
                      <Input
                        value={h.name}
                        onChange={(e) => setHost(i, { name: e.target.value })}
                        placeholder="Name"
                        className="border-border bg-background/40"
                        aria-label="Host name"
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="shrink-0 text-destructive hover:bg-destructive/10"
                        onClick={() =>
                          set(
                            "hosts",
                            hosts.filter((_, j) => j !== i),
                          )
                        }
                        aria-label={`Remove host ${h.name || i + 1}`}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                    <Input
                      value={h.role}
                      onChange={(e) => setHost(i, { role: e.target.value })}
                      placeholder="Role"
                      className="border-border bg-background/40"
                      aria-label="Host role"
                    />
                    <Textarea
                      value={h.bio}
                      onChange={(e) => setHost(i, { bio: e.target.value })}
                      placeholder="Biography"
                      className="min-h-20 border-border bg-background/40"
                      aria-label="Host biography"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={h.image ?? ""}
                        onChange={(e) => setHost(i, { image: e.target.value })}
                        placeholder="Photo URL"
                        className="min-w-0 flex-1 border-border bg-background/40"
                        aria-label="Host photo URL"
                      />
                      <GalleryPicker label="Pick" onPick={(url) => setHost(i, { image: url })} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {dirty && (
        <div className="admin-rise fixed inset-x-0 bottom-4 z-30 mx-auto flex w-[min(560px,calc(100%-2rem))] items-center justify-between gap-3 rounded-xl border border-primary/30 bg-popover/95 px-4 py-3 shadow-2xl backdrop-blur-md">
          <span className="text-sm">You have unsaved changes</span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setAbout(data ?? {})}>
              <RotateCcw aria-hidden="true" /> Discard
            </Button>
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Save aria-hidden="true" />
              )}{" "}
              Save changes
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function ImageField({
  value,
  fallback,
  onChange,
}: {
  value: string;
  fallback: string;
  onChange: (v: string) => void;
}) {
  const shown = value || fallback;
  const image = shown ? resolveImage(shown) : null;
  return (
    <div className="space-y-2">
      <div className="text-xs text-muted-foreground">Photo</div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-muted">
        {image ? (
          image.optimized ? (
            <OptimizedImage
              src={image}
              alt=""
              sizes="240px"
              maxWidth={960}
              className="h-full w-full object-cover"
            />
          ) : (
            <img src={image.src} alt="" className="h-full w-full object-cover" loading="lazy" />
          )
        ) : (
          <div className="grid h-full place-items-center text-muted-foreground">
            <ImageOff className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
        {!value && fallback && (
          <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
            Default photo
          </span>
        )}
      </div>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Photo URL (empty = default)"
        className="h-8 border-border bg-background/40 text-xs"
        aria-label="Photo URL"
      />
      <div className="flex gap-2">
        <GalleryPicker label="Choose" onPick={onChange} />
        {value && (
          <Button variant="ghost" size="sm" onClick={() => onChange("")}>
            Reset
          </Button>
        )}
      </div>
    </div>
  );
}
