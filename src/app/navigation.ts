import type { LucideIcon } from "lucide-react";
import { BookOpen, CalendarDays, Home, TrendingUp, Utensils } from "lucide-react";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
};

export const navItems: NavItem[] = [
  { to: "/", label: "Днес", icon: Home, end: true },
  { to: "/diary", label: "Дневник", icon: BookOpen },
  { to: "/foods", label: "Храни", icon: Utensils },
  { to: "/plan", label: "План", icon: CalendarDays },
  { to: "/progress", label: "Напредък", icon: TrendingUp },
];
