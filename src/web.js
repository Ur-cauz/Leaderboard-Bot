import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { EmbedBuilder } from "discord.js";
import express from "express";

import { endWeek } from "./leaderboard.js";
import { Refusal } from "./moderation.js";

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public");
const COOKIE = "leaderboard-session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_WRONG_TRIES = 8;
const ACTIONS = new Set(["kick", "ban", "timeout", "untimeout", "mute", "unmute"]);

const sha = (value) => createHash("sha256").update(value).digest();
const sameText = (a, b) => timingSafeEqual(sha(a), sha(b));

export function createWeb(context) {
  const { client, store, config, moderation } = context;
  const password = (config.password ?? "").length >= 12 ? config.password : null;
  // Signed with the password, so changing it signs every device out.
  const sign = (expires) => createHmac("sha256", password).update(`leaderboard:${expires}`).digest("hex");
  const signedIn = (request) => {
    const match = new RegExp(`(?:^|; )${COOKIE}=(\\d{13})\\.([0-9a-f]{64})(?:;|$)`).exec(request.headers.cookie ?? "");
    return Boolean(password && match && sameText(match[2], sign(match[1])) && Number(match[1]) > Date.now());
  };
  const server = () => {
    const guild = client.guilds.cache.first();
    if (!guild) throw new Refusal("The bot is not in a server yet, or not connected.");
    return guild;
  };

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  app.use((_request, response, next) => {
    response.set({ "Content-Security-Policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    next();
  });
  app.get("/health", (_request, response) => response.json({ ok: client.isReady() }));
  app.use(express.static(PUBLIC));
  app.get("/dashboard", (_request, response) => response.redirect("/"));

  const api = express.Router();
  api.use(express.json({ limit: "10kb" }), (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  const wrongTries = new Map();
  api.post("/session", async (request, response) => {
    if (!password) return response.status(503).json({ error: "The dashboard is locked. Set DASHBOARD_PASSWORD to at least 12 characters and restart the bot." });
    const now = Date.now();
    for (const [ip, entry] of wrongTries) if (entry.until < now) wrongTries.delete(ip);
    const tries = wrongTries.get(request.ip)?.count ?? 0;
    if (tries >= MAX_WRONG_TRIES) return response.status(429).json({ error: "Too many wrong tries. Wait ten minutes." });
    const given = request.body?.password;
    if (typeof given !== "string" || !sameText(given, password)) {
      wrongTries.set(request.ip, { count: tries + 1, until: now + WINDOW_MS });
      return response.status(401).json({ error: "That password is not right." });
    }
    wrongTries.delete(request.ip);
    const expires = now + SESSION_MS;
    response.cookie(COOKIE, `${expires}.${sign(String(expires))}`, { httpOnly: true, sameSite: "strict", secure: request.secure, maxAge: SESSION_MS });
    response.json({ ok: true });
  });
  api.delete("/session", (_request, response) => response.clearCookie(COOKIE).json({ ok: true }));

  // Everything below needs a signed-in session.
  api.use((request, response, next) => (signedIn(request) ? next() : response.status(401).json({ error: "Sign in first." })));

  api.get("/overview", async (_request, response) => {
    const guild = server();
    const members = await guild.members.fetch();
    const person = (id) => members.get(id)?.displayName ?? "Someone who left";
    response.json({
      server: guild.name,
      online: client.isReady(),
      messages: store.total(),
      ranking: store.ranking().map((entry) => ({ ...entry, name: person(entry.id) })),
      members: [...members.values()].map((member) => ({ id: member.id, name: member.displayName, username: member.user.username, bot: member.user.bot, muted: Boolean(store.savedRoles(member.id)), owner: member.id === guild.ownerId })).sort((a, b) => a.name.localeCompare(b.name)),
    });
  });

  api.post("/announcement", async (request, response) => {
    const { channel, message } = request.body ?? {};
    const id = { leaderboard: config.leaderboardChannel, suggestions: config.suggestionsChannel, logs: config.logsChannel }[channel];
    if (!id) throw new Refusal("That channel is not set up.");
    if (typeof message !== "string" || !message.trim() || message.length > 2000) throw new Refusal("Write between 1 and 2000 characters.");
    const target = await client.channels.fetch(id);
    await target.send({ embeds: [new EmbedBuilder().setTitle("Announcement").setColor("Blue").setDescription(message.trim()).setTimestamp()] });
    response.json({ ok: true });
  });

  api.post("/end-week", async (_request, response) => response.json({ ok: true, posted: await endWeek(context) }));

  api.post("/members/:id/:action", async (request, response) => {
    const { id, action } = request.params;
    if (!/^\d{17,20}$/.test(id) || !ACTIONS.has(action)) throw new Refusal("That is not something the bot can do.");
    const guild = server();
    const member = await guild.members.fetch(id).catch(() => null);
    if (!member) throw new Refusal("They are not in the server any more.");
    if (id === guild.ownerId || id === client.user.id) throw new Refusal("The bot cannot do that to the server owner or itself.");
    const reason = typeof request.body?.reason === "string" ? request.body.reason.trim().slice(0, 400) : "";
    await moderation[action](member, reason || "Done from the dashboard", request.body?.minutes);
    response.json({ ok: true });
  });

  api.use((_request, response) => response.status(404).json({ error: "Not found." }));
  api.use((error, _request, response, _next) => {
    if (error instanceof Refusal) return response.status(400).json({ error: error.message });
    if (error.status === 400 || error.status === 413) return response.status(error.status).json({ error: "That request could not be read." });
    console.error(`Dashboard request failed: ${error.message}`);
    response.status(502).json({ error: "Discord refused. Check that the bot's role is above theirs and that it has the right permissions." });
  });
  app.use("/api", api);
  return app;
}
