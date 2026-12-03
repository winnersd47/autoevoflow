import { Car, Cpu, CircuitBoard, Rocket, Bot, Plane, BatteryCharging, type LucideIcon } from 'lucide-react'

// Имена иконок из реестра отраслей (lib/industries/registry.ts → icon).
export const INDUSTRY_ICONS: Record<string, LucideIcon> = { Car, Cpu, CircuitBoard, Rocket, Bot, Plane, BatteryCharging }

export const industryIcon = (name: string): LucideIcon => INDUSTRY_ICONS[name] ?? Car
