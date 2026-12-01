import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { OptimizedImage } from "@/components/site/OptimizedImage";
import { fetchMediaMap } from "@/lib/gallery-media";
import { IMAGES } from "@/lib/assets";
import { resolveImage } from "@/lib/images";

/** Pick an image from the gallery or the site's own photos (returns its URL). */
export function GalleryPicker({
  onPick,
  label = "Choose from gallery",
}: {
  onPick: (url: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { data, isPending } = useQuery({
    queryKey: ["admin-picker-images"],
    enabled: open,
    staleTime: 60_000,
    queryFn: async () => {
      const [rows, media] = await Promise.all([
        supabase.from("gallery_images").select("id, image_url, alt").order("sort_order"),
        fetchMediaMap().catch(() => ({})),
      ]);
      const gallery = (rows.data ?? []).map((r) => ({
        id: r.id,
        url: r.image_url,
        image: resolveImage(r.image_url, media),
        alt: r.alt ?? "",
      }));
      const site = Object.values(IMAGES).map((u) => ({
        id: u,
        url: u,
        image: resolveImage(u),
        alt: "",
      }));
      return [...site, ...gallery].filter((x) => x.image?.optimized);
    },
  });
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-border"
        onClick={() => setOpen(true)}
      >
        <ImagePlus aria-hidden="true" /> {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto border-border bg-popover sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Choose a photo</DialogTitle>
            <DialogDescription>Site photos and web-optimized gallery photos.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {isPending
              ? Array.from({ length: 8 }, (_, i) => (
                  <Skeleton key={i} className="aspect-square w-full bg-muted" />
                ))
              : data?.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => {
                      onPick(x.url);
                      setOpen(false);
                    }}
                    className="group relative aspect-square overflow-hidden rounded-lg border border-border outline-none transition hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {x.image && (
                      <OptimizedImage
                        src={x.image}
                        alt={x.alt}
                        sizes="200px"
                        maxWidth={960}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    )}
                  </button>
                ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
