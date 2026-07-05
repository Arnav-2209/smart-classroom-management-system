type Mode = "normal" | "exam";
type EventType = "info" | "success" | "warning";

export interface ThingSpeakFeed {
  field1?: string;
  field2?: string;
  field3?: string;
  field4?: string;
  field5?: string;
  field6?: string;
  field7?: string;
  field8?: string;
  created_at?: string;
  source?: "demo" | "live";
}

export interface SensorSnapshot {
  temperature: number;
  humidity: number;
  occupancy: number;
  lightOn: boolean;
  fanOn: boolean;
  ldr: number;
  wifiDevices: number;
  btDevices: number;
}

export interface DerivedInsights extends SensorSnapshot {
  occupancyPercent: number;
  availableSeats: number;
  comfortScore: number;
  comfortLabel: string;
  utilization: string;
  readiness: number;
  lightingState: string;
  coolingState: string;
  energyEstimate: string;
  totalDevices: number;
  riskLevel: string;
}

export interface Doubt {
  desk: number;
  text?: string;
  time?: string | number;
  status?: "pending" | "resolved";
  resolved?: boolean;
}

export interface AlertEvent {
  time?: string | number;
  message?: string;
  msg?: string;
  type?: EventType;
}

export interface TimelineEvent {
  time: string;
  title: string;
  detail: string;
  type: EventType;
}

export interface FirebaseDB {
  db: unknown;
  ref: (db: unknown, path: string) => unknown;
  set: (reference: unknown, value: unknown) => Promise<void>;
  onValue: (reference: unknown, callback: (snapshot: { val: () => any }) => void) => void;
  update: (reference: unknown, value: Record<string, unknown>) => Promise<void>;
}

declare global {
  interface Window {
    THINGSPEAK_CONFIG?: { channelId?: string; readApiKey?: string };
    firebaseDB?: FirebaseDB;
    lucide?: { createIcons: () => void };
  }
}

export const CAPACITY = 150;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function parseFeed(feed: ThingSpeakFeed): SensorSnapshot {
  return {
    temperature: Number.parseFloat(feed.field1 || "0"),
    humidity: Number.parseFloat(feed.field2 || "0"),
    occupancy: Number.parseInt(feed.field3 || "0", 10),
    lightOn: feed.field4 === "1",
    fanOn: feed.field5 === "1",
    ldr: Number.parseInt(feed.field6 || "0", 10),
    wifiDevices: Number.parseInt(feed.field7 || "0", 10),
    btDevices: Number.parseInt(feed.field8 || "0", 10)
  };
}

export function calculateInsights(feed: ThingSpeakFeed, mode: Mode): DerivedInsights {
  const data = parseFeed(feed);
  const occupancyPercent = Math.round((data.occupancy / CAPACITY) * 100);
  const tempPenalty = Math.abs(data.temperature - 25) * 4;
  const humidityPenalty = data.humidity < 40 || data.humidity > 70 ? 12 : Math.abs(data.humidity - 55) * 0.35;
  const crowdPenalty = occupancyPercent > 80 ? 14 : occupancyPercent > 60 ? 7 : 0;
  const comfortScore = Math.round(clamp(100 - tempPenalty - humidityPenalty - crowdPenalty, 0, 100));
  const totalDevices = data.wifiDevices + data.btDevices;

  return {
    ...data,
    occupancyPercent,
    availableSeats: clamp(CAPACITY - data.occupancy, 0, CAPACITY),
    comfortScore,
    comfortLabel: comfortScore >= 85 ? "Excellent" : comfortScore >= 70 ? "Good" : comfortScore >= 55 ? "Watch" : "Poor",
    utilization: occupancyPercent >= 75 ? "High" : occupancyPercent >= 35 ? "Moderate" : "Low",
    readiness: Math.round(clamp((comfortScore * 0.7) + ((100 - occupancyPercent) * 0.2) + 8, 0, 100)),
    lightingState: data.lightOn ? "Auto on" : data.ldr < 2000 ? "Ready" : "Daylight",
    coolingState: data.fanOn ? "Fan running" : data.temperature >= 29 ? "Near trigger" : "Standby",
    energyEstimate: `${data.lightOn || data.fanOn ? 8 : 18}% saved`,
    totalDevices,
    riskLevel: mode === "exam" && totalDevices > 0 ? "Elevated risk" : "Low risk"
  };
}
