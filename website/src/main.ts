import "@ghostdagger/ghostid-theme-ghost/theme.css";
import { createApp } from "vue";
import App from "./App.vue";
import "./styles.css";
import { initializeAppearance } from "./appearance.js";

initializeAppearance();
createApp(App).mount("#app");
