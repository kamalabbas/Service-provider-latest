/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * The palette is derived from the brand logo green (#1A543C) on white. Green is for the brand,
 * actions and success; blue is for information, amber for "needs you", red for problems.
 * tests/theme.test.cjs checks that text and controls stay readable in both modes.
 */
const brandGreen = "#1A543C";
const brandGreenDarkMode = "#2A7A57";
const brandGreenLight = "#6FCF9F";

export const Colors = {
  light: {
    text: "#10231A",
    textMuted: "#5B6B63",
    background: "#FFFFFF",
    surface: "#FFFFFF",
    muted: "#EDF2EF",
    tint: brandGreen,
    icon: brandGreen,
    tabIconDefault: "#66766E",
    tabIconSelected: brandGreen,
    error: "#B42318",
    /** Fill of a destructive button, under buttonText. */
    danger: "#B42318",
    primary: brandGreen,
    primaryPressed: "#123D2B",
    primaryLight: "#E3EEE8",
    borderColor: "#83948B",
    placeholder: "#66766E",
    buttonText: "#FFFFFF",
    separatorColor: "#DCE5E0",
    optionSeparator: "#E1E8E4",
    success: "#25703F",
    successSurface: "#E5F3EA",
    errorSurface: "#FCEBE9",
    warning: "#8A5A0B",
    warningSurface: "#FDF3DC",
    info: "#1D5F8A",
    infoSurface: "#E3EFF7",
    /** Filled rating stars. */
    star: "#C27C0E",
    /** Behind a segmented control, so it shows on the page. */
    track: "#E0E9E5",
    /** A card that has ended, instead of the brand green. */
    inactive: "#55635C",
    overlay: "rgba(13, 26, 20, 0.45)",
    white: "#FFFFFF",
  },
  // A softer charcoal green: layers stay distinguishable and text stays readable.
  dark: {
    text: "#EEF3F0",
    textMuted: "#B0C1B8",
    background: "#1F2A25",
    surface: "#28352F",
    muted: "#1A2420",
    tint: brandGreenLight,
    icon: brandGreenLight,
    tabIconDefault: "#97AAA1",
    tabIconSelected: brandGreenLight,
    error: "#F28B80",
    danger: "#C2443A",
    primary: brandGreenDarkMode,
    primaryPressed: "#21664A",
    primaryLight: "#2D4C3E",
    borderColor: "#73897D",
    placeholder: "#97AAA1",
    buttonText: "#FFFFFF",
    separatorColor: "#36473F",
    optionSeparator: "#41554B",
    success: "#4CB97F",
    successSurface: "#223F2E",
    errorSurface: "#4A2825",
    warning: "#E0B04A",
    warningSurface: "#45391A",
    info: "#8CC4EA",
    infoSurface: "#21394A",
    star: "#E0B04A",
    track: "#121A17",
    inactive: "#55635C",
    overlay: "rgba(0, 0, 0, 0.6)",
    white: "#FFFFFF",
  },
};
