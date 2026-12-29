import "dotenv/config";

import { Client, Events, GatewayIntentBits } from "discord.js";
import cron from "node-cron";

import { createCommands } from "./src/commands.js";
import { endWeek } from "./src/leaderboard.js";
import { createModeration } from "./src/moderation.js";
import { createStore } from "./src/store.js";
import { createWeb } from "./src/web.js";

const env = process.env;
if (!env.TOKEN) {
  console.error("TOKEN is missing. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

const config = {
  password: env.DASHBOARD_PASSWORD,
  leaderboardChannel: env.LEADERBOARD_CHANNEL_ID,
  suggestionsChannel: env.SUGGESTIONS_CHANNEL_ID,
  logsChannel: env.LOGS_CHANNEL_ID,
  winnerRole: env.WINNER_ROLE_ID,
};

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMembers],
  allowedMentions: { parse: [], repliedUser: true }, // text typed by a member must never ping everyone
});
const store = createStore("./data", { oldFile: "./leaderboard.json" });
const context = { client, store, config, moderation: createModeration(store) };

client.on(Events.MessageCreate, createCommands(context));
client.on(Events.Error, (error) => console.error(`Discord: ${error.message}`));
client.once(Events.ClientReady, () => console.log(`Signed in as ${client.user.tag}`));
process.on("unhandledRejection", (error) => console.error("Unexpected:", error));

cron.schedule("0 0 * * 0", () => endWeek(context).catch((error) => console.error(`Could not post the leaderboard: ${error.message}`)));
setInterval(() => store.save(), 30_000);

const port = Number(env.PORT) || 3000;
createWeb(context).listen(port, () => console.log(`Dashboard on http://localhost:${port}${(env.DASHBOARD_PASSWORD ?? "").length < 12 ? " (locked: set DASHBOARD_PASSWORD to at least 12 characters)" : ""}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    store.save();
    await client.destroy();
    process.exit(0);
  });
}

try {
  await client.login(env.TOKEN);
} catch (error) {
  console.error(`Could not sign in to Discord: ${error.message}`);
  process.exit(1);
}
