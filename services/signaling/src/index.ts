import { loadSignalingConfig } from "./config.js";
import { startSignalingServer } from "./server.js";

export * from "./config.js";
export * from "./rate-limit.js";
export * from "./registry.js";
export * from "./server.js";
export * from "./turn.js";

if (import.meta.main) {
  const config = loadSignalingConfig();
  const running = startSignalingServer({
    config,
    onEvent(event) {
      console.info(JSON.stringify(event));
    }
  });
  console.info(
    JSON.stringify({ event: "relay.started", hostname: config.hostname, port: running.server.port })
  );

  const shutdown = async (): Promise<void> => {
    await running.stop();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
