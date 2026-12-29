// A made-up Discord server, so the tests and the preview never contact Discord.
import { Collection } from "discord.js";

import { createModeration } from "../src/moderation.js";
import { createStore } from "../src/store.js";

const id = (n) => `10000000000000000${n}`;

export function pretendServer(folder) {
  const log = [];
  const role = (roleId, name, position, managed = false) => ({ id: roleId, name, position, managed });
  const guild = { id: "guild", name: "Pretend server", ownerId: id(1), channels: { cache: new Collection() } };
  const roles = new Collection([["guild", role("guild", "@everyone", 0)], ["member", role("member", "Member", 1)], ["artist", role("artist", "Artist", 2)], ["boost", role("boost", "Booster", 3, true)], ["mod", role("mod", "Moderator", 5)], ["admin", role("admin", "Admin", 9)], ["winner", role("winner", "Winner", 4)]]);
  guild.roles = { cache: roles, create: async ({ name }) => { const made = role("muted", name, 1); roles.set("muted", made); return made; }, fetch: async (roleId) => roles.get(roleId) ?? null };
  roles.get("winner").members = { values: () => members.filter((member) => member.roles.cache.has("winner")).values() };

  const members = new Collection();
  const add = (n, name, roleIds, extra = {}) => {
    const member = { id: id(n), displayName: name, guild, user: { id: id(n), username: name.toLowerCase(), tag: name.toLowerCase(), bot: false, ...extra }, permissions: { has: (permission) => id(n) === guild.ownerId || roleIds.includes("admin") || (roleIds.includes("mod") && permission !== "Administrator") } };
    member.roles = {
      cache: new Collection(["guild", ...roleIds].map((r) => [r, roles.get(r)])),
      get highest() { return [...this.cache.values()].sort((a, b) => b.position - a.position)[0]; },
      async set(ids) { if (member.unmanageable) throw new Error("Missing Permissions"); this.cache = new Collection(["guild", ...ids].map((r) => [r, roles.get(r)])); },
      async add(r) { this.cache.set(r, roles.get(r)); },
      async remove(r) { this.cache.delete(r); },
    };
    for (const action of ["kick", "ban", "timeout"]) member[action] = async (...args) => { log.push([action, name, ...args]); };
    members.set(member.id, member);
    return member;
  };
  const people = { owner: add(1, "Olive", []), admin: add(2, "Adam", ["admin"]), mod: add(3, "Mo", ["mod"]), ana: add(4, "Ana", ["member", "artist", "boost"]), ben: add(5, "Ben", ["member"]), cleo: add(6, "Cleo", ["member", "winner"]), robot: add(7, "Robot", ["member"], { bot: true }) };
  guild.members = { cache: members, fetch: async (memberId) => { if (!memberId) return members; if (members.has(memberId)) return members.get(memberId); throw new Error("Unknown Member"); }, unban: async (memberId) => log.push(["unban", memberId]) };

  const sent = [];
  const channel = (channelId) => ({ id: channelId, name: channelId, guild, send: async (content) => { if (channel.broken) throw new Error("Missing Access"); sent.push([channelId, content]); return { react: async () => {}, delete: async () => {} }; }, bulkDelete: async (n) => ({ size: n }) });
  const client = { user: { id: id(7), tag: "robot" }, isReady: () => true, guilds: { cache: new Collection([["guild", guild]]) }, channels: { fetch: async (channelId) => channel(channelId) } };

  const store = createStore(folder);
  const config = { leaderboardChannel: "leaderboard", suggestionsChannel: "ideas", logsChannel: "logs", winnerRole: "winner" };
  const message = (author, content, mentioned) => {
    const replies = [];
    return { author: { ...author.user, displayAvatarURL: () => "https://example.com/a.png" }, member: author, guild, content, replies, channel: channel("chat"), mentions: { members: new Collection(mentioned ? [[mentioned.id, mentioned]] : []) }, reply: async (text) => replies.push(text), react: async () => {}, delete: async () => {} };
  };
  return { client, store, config, moderation: createModeration(store), people, log, sent, message, breakChannels: (on) => { channel.broken = on; } };
}
