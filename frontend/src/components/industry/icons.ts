import { Car, Cpu, CircuitBoard, Rocket, Bot, Plane, BatteryCharging, PawPrint, type LucideIcon } from 'lucide-react'

// Имена иконок из реестра справочников (lib/industries/registry.ts → icon).
export const INDUSTRY_ICONS: Record<string, LucideIcon> = { Car, Cpu, CircuitBoard, Rocket, Bot, Plane, BatteryCharging, PawPrint }

export const industryIcon = (name: string): LucideIcon => INDUSTRY_ICONS[name] ?? Car
