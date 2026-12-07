import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.orso.charts",
  appName: "Orso",
  webDir: "dist",
  backgroundColor: "#0a0f1e",
  ios: { contentInset: "never" },
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { iconColor: "#5b8cff" },
  },
};

export default config;
