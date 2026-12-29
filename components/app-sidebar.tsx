'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import { Calculator,
  Home,
  Landmark,
  ReceiptText,
  Wallet,
  FileBarChart2,
  BookOpen,
  ShieldCheck,
  ChevronsLeft,
  ChevronsRight,
  Layers2,
  Tag,
  ArrowLeftRight,
  ClipboardList,
  Users,
  Inbox,
  Mail,
  Building2,
  Globe,
  Banknote,
  ListTree,
  Package,
  Scale,
  FileSpreadsheet,
  DollarSign,
  TrendingUp,
  BarChart3,
  UserCheck,
  Settings,
  PanelLeftClose,
  LucideIcon,
  Layout,
} from 'lucide-react';
import { cn } from '@/components/ui/utils';
import { useNavConfig } from '@/components/nav-config-context';
import { MASTER_NAV } from '@/lib/nav/master';
import { getIcon } from '@/lib/nav/icons';
import { useI18n } from '@/lib/i18n/client';

type NavItem = {
  label: string;
  href: string;
  icon: React.ElementType;
  matchPrefix?: string;
};

type NavGroup = {
  title: string;
  /** Default groups are translated; a folder a user named keeps its name as typed. */
  translateTitle?: boolean;
  items: NavItem[];
};

const NAV: NavGroup[] = [
  {
    title: 'Banking',
    items: [
      { label: 'Bank Transactions', href: '/dictionaries/bank-transactions', icon: Landmark, matchPrefix: '/dictionaries/bank-transactions' },
      { label: 'Cash Transactions', href: '/dictionaries/cash-transactions', icon: Banknote },
      { label: 'TX Batches', href: '/bank-transaction-batches', icon: Layers2 },
      { label: 'Waybills In', href: '/dictionaries/waybills', icon: ClipboardList },
      { label: 'Waybill Items', href: '/dictionaries/waybill-items', icon: ListTree },
      { label: 'ORIS Export', href: '/dictionaries/oris-export', icon: FileSpreadsheet },
    ],
  },
  {
    title: 'Finance',
    items: [
      { label: 'Payments', href: '/dictionaries/payments', icon: Wallet },
      { label: 'Payments Ledger', href: '/dictionaries/payments-ledger', icon: ReceiptText },
      { label: 'Payment Redistribution', href: '/dictionaries/payment-redistribution', icon: ArrowLeftRight },
      { label: 'Salary Accruals', href: '/dictionaries/salary-accruals', icon: DollarSign },
      { label: 'NBG Rates', href: '/dictionaries/nbg-rates', icon: TrendingUp },
      { label: 'Conversions', href: '/dictionaries/conversions', icon: Scale },
      { label: 'Handovers', href: '/handovers', icon: ClipboardList },
    ],
  },
  {
    title: 'Reports',
    items: [
      { label: 'Payments Report', href: '/dictionaries/payments-report', icon: FileBarChart2 },
      { label: 'Projects Report', href: '/dictionaries/projects-report', icon: BarChart3 },
      { label: 'Forecasts', href: '/forecasts', icon: Calculator, matchPrefix: '/forecasts' },
      { label: 'Services Report', href: '/dictionaries/services-report', icon: FileSpreadsheet },
    ],
  },
  {
    title: 'Dictionaries',
    items: [
      { label: 'Counteragents', href: '/dictionaries/counteragents', icon: UserCheck, matchPrefix: '/dictionaries/counteragents' },
      { label: 'Projects', href: '/admin/projects', icon: Building2 },
      { label: 'Jobs', href: '/dictionaries/jobs', icon: Layers2 },
      { label: 'Brands', href: '/dictionaries/brands', icon: Tag },
      { label: 'Banks', href: '/dictionaries/banks', icon: Landmark },
      { label: 'Bank Accounts', href: '/dictionaries/bank-accounts', icon: Banknote },
      { label: 'Currencies', href: '/dictionaries/currencies', icon: Globe },
      { label: 'Countries', href: '/dictionaries/countries', icon: Globe, matchPrefix: '/dictionaries/countries' },
      { label: 'Entity Types', href: '/dictionaries/entity-types', icon: ListTree, matchPrefix: '/dictionaries/entity-types' },
      { label: 'Parsing Rules', href: '/dictionaries/parsing-scheme-rules', icon: Settings },
      { label: 'Inventories', href: '/dictionaries/inventories', icon: Package },
      { label: 'Dimensions', href: '/dictionaries/dimensions', icon: Scale },
    ],
  },
  {
    title: 'Admin',
    items: [
      { label: 'Requests', href: '/admin/ai-requests', icon: Inbox },
      { label: 'Mailing Lists', href: '/admin/mailing-lists', icon: Mail },
      { label: 'Users', href: '/admin/users', icon: Users },
      { label: 'Financial Codes', href: '/admin/financial-codes', icon: BookOpen },
      { label: 'Templates', href: '/admin/templates', icon: Layout },
      { label: 'Attachments', href: '/admin/attachments', icon: FileSpreadsheet },
      { label: 'Document Types', href: '/admin/document-types', icon: ClipboardList },
      { label: 'Glossary', href: '/admin/glossary', icon: BookOpen },
      { label: 'Permissions', href: '/admin/permissions', icon: ShieldCheck },
    ],
  },
];

function isActive(pathname: string, item: NavItem): boolean {
  if (item.matchPrefix) return pathname.startsWith(item.matchPrefix);
  return pathname === item.href;
}

export function AppSidebar() {
  const pathname = usePathname();
  const { setOpen } = useSidebar();
  const { config } = useNavConfig();
  const { tx } = useI18n();
  // Menu texts in the user's language (bilingual app, 2026-12-03): items by route, default groups by name.
  const itemLabel = (item: NavItem) => tx(`nav.${item.href}`, item.label);
  const groupTitle = (group: NavGroup) => (group.translateTitle ? tx(`navGroup.${group.title}`, group.title) : group.title);

  const handleNavClick = () => setOpen(false);

  // Build nav groups: dynamic if user has folders, otherwise static fallback
  const navGroups = useMemo<NavGroup[]>(() => {
    if (!config || config.folders.length === 0) return NAV.map((g) => ({ ...g, translateTitle: true }));

    const itemsMap = Object.fromEntries(config.items.map(i => [i.routeKey, i]));

    // Map master items into folder buckets
    const grouped: Record<string, typeof MASTER_NAV> = {};
    const uncategorized: typeof MASTER_NAV = [];

    MASTER_NAV.forEach(master => {
      const override = itemsMap[master.routeKey];
      const folderId = override?.folderId ?? null;
      if (folderId) {
        if (!grouped[folderId]) grouped[folderId] = [];
        grouped[folderId].push(master);
      } else {
        uncategorized.push(master);
      }
    });

    const groups: NavGroup[] = [];

    // User-defined folders (only if they have items)
    for (const folder of config.folders) {
      const folderItems = grouped[folder.id];
      if (!folderItems?.length) continue;
      const sortedFolderItems = [...folderItems].sort(
        (a, b) => (itemsMap[a.routeKey]?.sortOrder ?? 999) - (itemsMap[b.routeKey]?.sortOrder ?? 999)
      );
      groups.push({
        title: folder.name,
        items: sortedFolderItems.map(m => ({
          label: m.label,
          href: m.routeKey,
          icon: getIcon(itemsMap[m.routeKey]?.icon ?? m.defaultIcon) as React.ElementType,
          matchPrefix: m.routeKey !== '/' ? m.routeKey : undefined,
        })),
      });
    }

    // Uncategorized items grouped by default group, sorted by sortOrder within each group
    const sortedUncategorized = [...uncategorized].sort(
      (a, b) => (itemsMap[a.routeKey]?.sortOrder ?? 999) - (itemsMap[b.routeKey]?.sortOrder ?? 999)
    );
    const byDefault: Record<string, typeof MASTER_NAV> = {};
    sortedUncategorized.forEach(m => {
      if (!byDefault[m.defaultGroup]) byDefault[m.defaultGroup] = [];
      byDefault[m.defaultGroup].push(m);
    });
    const defaultGroupOrder = ['Overview', 'Banking', 'Finance', 'Reports', 'Dictionaries', 'Admin'];
    const sortedDefaultGroups = Object.keys(byDefault).sort(
      (a, b) => (defaultGroupOrder.indexOf(a) - defaultGroupOrder.indexOf(b))
    );
    for (const group of sortedDefaultGroups) {
      groups.push({
        title: group,
        translateTitle: true,
        items: byDefault[group].map(m => ({
          label: m.label,
          href: m.routeKey,
          icon: getIcon(itemsMap[m.routeKey]?.icon ?? m.defaultIcon) as React.ElementType,
          matchPrefix: m.routeKey !== '/' ? m.routeKey : undefined,
        })),
      });
    }

    return groups;
  }, [config]);

  return (
    <Sidebar collapsible="icon" variant="sidebar">
      {/* Pinned Home */}
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="pb-2 pt-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={pathname === '/'}
                tooltip={tx('nav./', 'Home')}
                className={cn(
                  'h-8 rounded-md px-2 text-[13px] font-medium transition-colors',
                  pathname === '/'
                    ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                )}
              >
                <Link href="/" onClick={handleNavClick}>
                  <Home className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tx('nav./', 'Home')}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
      </SidebarHeader>

      {/* Navigation */}
      <SidebarContent className="py-2">
        {/* A saved folder and a default group can share a title (e.g. "Admin"), so the index keeps keys unique. */}
        {navGroups.map((group, groupIndex) => (
          <SidebarGroup key={`${groupIndex}-${group.title}`} className="px-2">
            <SidebarGroupLabel className="px-2 text-[10px] font-semibold uppercase tracking-widest text-sidebar-foreground/50">
              {groupTitle(group)}
            </SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={itemLabel(item)}
                      className={cn(
                        'group h-8 rounded-md px-2 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                          : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      )}
                    >
                      <Link href={item.href} onClick={handleNavClick}>
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{itemLabel(item)}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border px-2 py-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              isActive={pathname === '/dictionaries'}
              tooltip={tx('nav./dictionaries', 'Navigation Organizer')}
              className={cn(
                'h-8 rounded-md px-2 text-[13px] font-medium transition-colors',
                pathname === '/dictionaries'
                  ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              )}
            >
              <Link href="/dictionaries" onClick={handleNavClick}>
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate group-data-[state=collapsed]:hidden">{tx('nav./dictionaries', 'Navigation Organizer')}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
