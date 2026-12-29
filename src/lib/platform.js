import { Capacitor } from "@capacitor/core";

/**
 * True when the app is running inside the Capacitor Android or iOS shell.
 * False on the website, including mobile browsers and home-screen PWAs.
 */
export function isNativeApp() {
  return Capacitor.isNativePlatform();
}
