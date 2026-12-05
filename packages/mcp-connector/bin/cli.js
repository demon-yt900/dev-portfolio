#!/usr/bin/env node
import { LocalMcpConnector, parseCliArgs, redactToken } from "../src/connector.mjs";

const args = parseCliArgs(process.argv.slice(2));
if (!args.url || !args.token || !args.command) {
  console.error(
    "Usage: byo-ai-mcp --url wss://<relay-host>/ws/mcp --token <pairing-token> --cmd <mcp-binary> [-- <args...>]"
  );
  process.exit(1);
}

const connector = new LocalMcpConnector({
  relayUrl: args.url,
  pairingToken: args.token,
  command: args.command,
  commandArgs: args.commandArgs,
  onLog: (level, msg) => {
    const safe = redactToken(msg, [args.token]);
    console[level === "error" ? "error" : "log"](`[byo-ai-mcp] ${safe}`);
  },
});

process.on("SIGINT", () => {
  connector.shutdown();
  process.exit(0);
});
process.on("SIGTERM", () => {
  connector.shutdown();
  process.exit(0);
});

connector.connect();
