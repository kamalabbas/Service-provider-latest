import { usePreventScreenCapture } from "expo-screen-capture";

/**
 * Blocks screenshots and screen recording everywhere in the app. Android blocks them (and blanks
 * the app in the recent-apps view); iOS can't block screenshots, but recordings show a blank screen.
 */
export function ScreenCaptureGuard() {
  usePreventScreenCapture();
  return null;
}
