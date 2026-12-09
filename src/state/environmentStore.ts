import { create } from "zustand";

export type TimeOfDay = "morning" | "afternoon" | "golden_hour" | "night";
export type DetailQuality = "high" | "balanced";

type EnvironmentStore = {
  timeOfDay: TimeOfDay;
  shadowsEnabled: boolean;
  detailQuality: DetailQuality;
  showStreetDetails: boolean;
  setTimeOfDay: (timeOfDay: TimeOfDay) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  setDetailQuality: (quality: DetailQuality) => void;
  setShowStreetDetails: (show: boolean) => void;
};

export const useEnvironmentStore = create<EnvironmentStore>((set) => ({
  timeOfDay: "golden_hour",
  shadowsEnabled: true,
  detailQuality: "high",
  showStreetDetails: true,
  setTimeOfDay: (timeOfDay) => set({ timeOfDay }),
  setShadowsEnabled: (shadowsEnabled) => set({ shadowsEnabled }),
  setDetailQuality: (detailQuality) => set({ detailQuality }),
  setShowStreetDetails: (showStreetDetails) => set({ showStreetDetails }),
}));
