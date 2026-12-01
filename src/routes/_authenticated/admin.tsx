import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  BookOpen,
  CalendarCheck2,
  CalendarClock,
  CalendarX2,
  ChevronsUpDown,
  ExternalLink,
  Gauge,
  HardDrive,
  HelpCircle,
  Images,
  Inbox,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Search,
  Settings,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { bookingsQuery, countByStatus, experienceLabel } from "@/lib/admin/bookings";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [{ title: "Admin — SABACHO" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: AdminLayout,
});

type NavItem = {
  title: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  status?: "pending" | "confirmed" | "cancelled";
  exact?: boolean;
};
const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: "Overview",
    items: [
      { title: "Dashboard", to: "/admin", icon: LayoutDashboard, exact: true },
      { title: "Analytics", to: "/admin/analytics", icon: BarChart3 },
    ],
  },
  {
    label: "Bookings",
    items: [
      { title: "All bookings", to: "/admin/bookings", icon: Inbox },
      { title: "Pending", to: "/admin/bookings", icon: CalendarClock, status: "pending" },
      { title: "Confirmed", to: "/admin/bookings", icon: CalendarCheck2, status: "confirmed" },
      { title: "Cancelled", to: "/admin/bookings", icon: CalendarX2, status: "cancelled" },
    ],
  },
  {
    label: "Content",
    items: [
      { title: "Gallery", to: "/admin/gallery", icon: Images },
      { title: "About page", to: "/admin/about", icon: BookOpen },
      { title: "FAQ", to: "/admin/faqs", icon: HelpCircle },
      { title: "Contact notice", to: "/admin/notice", icon: Megaphone },
    ],
  },
  {
    label: "System",
    items: [
      { title: "Storage & media", to: "/admin/storage", icon: HardDrive },
      { title: "Performance", to: "/admin/performance", icon: Gauge },
      { title: "Settings", to: "/admin/settings", icon: Settings },
    ],
  },
];

function AdminLayout() {
  const { user } = Route.useRouteContext();
  // Admin-only design tokens: on <html> so portals (dialogs, menus, toasts) are themed too;
  // removed on the way out so nothing reaches the public site.
  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("admin-theme");
    return () => html.classList.remove("admin-theme");
  }, []);

  return (
    <TooltipProvider delayDuration={150}>
      <SidebarProvider>
        <AdminSidebar email={user?.email ?? ""} />
        <SidebarInset className="min-w-0 bg-transparent md:peer-data-[variant=inset]:shadow-none">
          <TopBar />
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-16 pt-6 md:px-8">
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

function useLocationInfo() {
  return useRouterState({
    select: (s) => ({
      pathname: s.location.pathname,
      status: (s.location.search as { status?: string }).status,
    }),
  });
}

function AdminSidebar({ email }: { email: string }) {
  const { pathname, status } = useLocationInfo();
  const { data: bookings } = useQuery(bookingsQuery);
  const counts = useMemo(() => countByStatus(bookings ?? []), [bookings]);
  const { setOpenMobile, isMobile } = useSidebar();
  const navigate = useNavigate();

  const isActive = (it: NavItem) => {
    if (it.to === "/admin/bookings")
      return pathname === it.to && (it.status ?? undefined) === (status ?? undefined);
    return it.exact ? pathname === it.to || pathname === `${it.to}/` : pathname.startsWith(it.to);
  };

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/admin/login" });
  }

  return (
    <Sidebar collapsible="icon" variant="inset" className="border-r-0">
      <SidebarHeader className="px-3 pt-4">
        <Link
          to="/admin"
          className="flex items-center gap-2.5 rounded-md px-1 py-1 group-data-[collapsible=icon]:px-0"
          onClick={() => isMobile && setOpenMobile(false)}
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[oklch(0.86_0.11_85)] to-[oklch(0.68_0.12_70)] text-[13px] font-bold text-[oklch(0.18_0.02_70)] shadow-[0_6px_18px_-6px_oklch(0.8_0.115_82/0.6)]">
            S
          </span>
          <span className="min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
            <span className="block text-sm font-semibold tracking-[0.18em] text-foreground">
              SABACHO
            </span>
            <span className="block text-[11px] text-muted-foreground">Admin console</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent className="px-1">
        {NAV.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">
              {group.label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((it) => {
                  const active = isActive(it);
                  const badge = it.status
                    ? counts[it.status]
                    : it.to === "/admin/bookings"
                      ? (bookings?.length ?? 0)
                      : null;
                  return (
                    <SidebarMenuItem key={it.title}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={it.title}
                        className={cn(
                          "h-8 gap-2.5 text-[13px] text-sidebar-foreground/85 transition-colors",
                          "data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-foreground data-[active=true]:shadow-[inset_2px_0_0_0_var(--primary)]",
                        )}
                      >
                        <Link
                          to={it.to}
                          search={it.to === "/admin/bookings" ? { status: it.status } : undefined}
                          onClick={() => isMobile && setOpenMobile(false)}
                        >
                          <it.icon
                            className={cn(
                              "h-4 w-4",
                              active ? "text-primary" : "text-muted-foreground",
                            )}
                          />
                          <span>{it.title}</span>
                        </Link>
                      </SidebarMenuButton>
                      {badge !== null && badge > 0 && (
                        <SidebarMenuBadge
                          className={cn(
                            "rounded-full px-1.5 text-[10.5px] tabular-nums",
                            it.status === "pending"
                              ? "bg-[var(--admin-warning)]/15 text-[var(--admin-warning)]"
                              : "text-muted-foreground",
                          )}
                        >
                          {badge}
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background/50 text-xs font-semibold uppercase text-primary">
                    {(email || "A").slice(0, 1)}
                  </span>
                  <span className="grid min-w-0 flex-1 text-left leading-tight">
                    <span className="truncate text-[13px] font-medium">Administrator</span>
                    <span className="truncate text-[11px] text-muted-foreground">{email}</span>
                  </span>
                  <ChevronsUpDown className="ml-auto h-4 w-4 text-muted-foreground" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="start"
                className="w-[--radix-dropdown-menu-trigger-width] min-w-56 border-border bg-popover"
              >
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  {email}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link to="/admin/settings">
                    <Settings /> Settings
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href="/" target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> View website
                  </a>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={signOut}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

const TITLES: Record<string, [string, string]> = {
  "/admin": ["Overview", "Dashboard"],
  "/admin/analytics": ["Overview", "Analytics"],
  "/admin/bookings": ["Bookings", "Bookings"],
  "/admin/gallery": ["Content", "Gallery"],
  "/admin/about": ["Content", "About page"],
  "/admin/faqs": ["Content", "FAQ"],
  "/admin/notice": ["Content", "Contact notice"],
  "/admin/storage": ["System", "Storage & media"],
  "/admin/performance": ["System", "Performance"],
  "/admin/settings": ["System", "Settings"],
};

function TopBar() {
  const { pathname, status } = useLocationInfo();
  const [section, page] = TITLES[pathname.replace(/\/$/, "") || "/admin"] ?? ["Admin", ""];
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/70 px-3 backdrop-blur-md md:px-5">
      <SidebarTrigger className="-ml-1 text-muted-foreground hover:text-foreground" />
      <Separator orientation="vertical" className="mx-1 h-4" />
      <Breadcrumb>
        <BreadcrumbList className="text-[13px]">
          <BreadcrumbItem className="hidden sm:inline-flex">{section}</BreadcrumbItem>
          <BreadcrumbSeparator className="hidden sm:inline-flex" />
          <BreadcrumbItem>
            <BreadcrumbPage className="font-medium">
              {page}
              {pathname.startsWith("/admin/bookings") && status
                ? ` · ${status[0].toUpperCase()}${status.slice(1)}`
                : ""}
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden h-8 w-64 items-center gap-2 rounded-lg border border-border bg-card/60 px-2.5 text-[13px] text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground md:flex"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          Search or jump to…
          <kbd className="ml-auto rounded border border-border bg-background/60 px-1.5 font-sans text-[10.5px]">
            Ctrl K
          </kbd>
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 md:hidden"
          onClick={() => setPaletteOpen(true)}
          aria-label="Search"
        >
          <Search />
        </Button>
        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 border-border bg-card/60 text-xs"
        >
          <a href="/" target="_blank" rel="noopener noreferrer">
            <ExternalLink aria-hidden="true" /> <span className="hidden sm:inline">View site</span>
          </a>
        </Button>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </header>
  );
}

function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const navigate = useNavigate();
  const { data: bookings } = useQuery({ ...bookingsQuery, enabled: open });
  const go = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden border-border bg-popover p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Command menu</DialogTitle>
        <DialogDescription className="sr-only">
          Search pages, actions and bookings
        </DialogDescription>
        <Command className="bg-transparent [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.12em] [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2.5 [&_[cmdk-item]]:py-2">
          <CommandInput placeholder="Search pages, actions, guests…" />
          <CommandList className="max-h-[60vh]">
            <CommandEmpty>Nothing found.</CommandEmpty>
            {NAV.map((g) => (
              <CommandGroup key={g.label} heading={g.label}>
                {g.items.map((it) => (
                  <CommandItem
                    key={it.title}
                    value={`${g.label} ${it.title}`}
                    onSelect={() =>
                      go(() =>
                        navigate({
                          to: it.to,
                          search: it.to === "/admin/bookings" ? { status: it.status } : undefined,
                        }),
                      )
                    }
                  >
                    <it.icon className="text-muted-foreground" />
                    {it.title}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            <CommandGroup heading="Actions">
              <CommandItem
                value="upload photos gallery"
                onSelect={() =>
                  go(() => navigate({ to: "/admin/gallery", search: { upload: true } }))
                }
              >
                <Images className="text-muted-foreground" /> Upload photos
              </CommandItem>
              <CommandItem
                value="open website"
                onSelect={() => go(() => window.open("/", "_blank", "noopener"))}
              >
                <ExternalLink className="text-muted-foreground" /> Open the website
                <CommandShortcut>↗</CommandShortcut>
              </CommandItem>
            </CommandGroup>
            {bookings && bookings.length > 0 && (
              <CommandGroup heading="Bookings">
                {bookings.slice(0, 50).map((b) => (
                  <CommandItem
                    key={b.id}
                    value={`booking ${b.name} ${b.email} ${b.phone ?? ""} ${b.booking_date}`}
                    onSelect={() =>
                      go(() => navigate({ to: "/admin/bookings", search: { booking: b.id } }))
                    }
                  >
                    <Inbox className="text-muted-foreground" />
                    <span className="truncate">{b.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {b.booking_date} · {experienceLabel(b.experience)}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
