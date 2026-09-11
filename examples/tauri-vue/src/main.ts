import { createApp } from "vue";
import "@ghostid/theme-reference/theme.css";
import "./workbench.css";
import App from "./App.vue";
import { installNativeAcceptanceLogGuard, runNativeAcceptance } from "./native-acceptance.js";

const nativeAcceptanceLogGuard = installNativeAcceptanceLogGuard();
createApp(App).mount("#app");
void runNativeAcceptance(nativeAcceptanceLogGuard).catch(() => undefined);
