// Settings lives in the polish layer now: a tabbed screen (Graphics · Audio · Accessibility ·
// Controls · Game) with live previews, read-aloud narration, colour-vision filters and controller
// support. Same default export and the same mount params ({ back?, backParams?, onBack? }), so the
// router (main.ts) and the pause-menu overlay (ui/overlayScreens.ts) load it through this file unchanged.
// To add an option, add a row in src/polish/settings/SettingsScreen.ts.
export { default } from '../../polish/settings/SettingsScreen';
