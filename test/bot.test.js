import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { createCommands } from "../src/commands.js";
import { endWeek } from "../src/leaderboard.js";
import { createStore } from "../src/store.js";
import { createWeb } from "../src/web.js";
import { pretendServer } from "./pretend.js";

const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-"));
const roleIds = (member) => [...member.roles.cache.keys()].filter((id) => id !== "guild").sort();

test("counts survive a restart, and a broken file is kept", () => {
  const folder = temporary();
  const old = path.join(folder, "old.json");
  fs.writeFileSync(old, '{"a":2}');
  let store = createStore(path.join(folder, "data"), { oldFile: old });
  store.count("a");
  store.save();
  store = createStore(path.join(folder, "data"), { oldFile: old });
  assert.deepEqual(store.ranking(), [{ id: "a", messages: 3 }]);
  fs.writeFileSync(path.join(folder, "data/leaderboard.json"), "{oops");
  assert.equal(createStore(path.join(folder, "data")).total(), 0);
  assert.ok(fs.readdirSync(path.join(folder, "data")).some((name) => name.includes("broken")));
});

test("only people with permission and a higher role can moderate", async () => {
  const s = pretendServer(temporary());
  const { owner, admin, mod, ana, ben } = s.people;
  const tryIt = async (who, text, target) => {
    const message = s.message(who, text, target);
    await createCommands(s)(message); // a new one each time, so the wait between commands does not get in the way
    return message.replies[0];
  };
  assert.match(await tryIt(ben, "!kick <@1>", ana), /permission/);
  for (const command of ["kick", "ban", "timeout", "mute"]) {
    assert.match(await tryIt(mod, `!${command} <@1>`, admin), /lower role/, command);
    assert.match(await tryIt(admin, `!${command} <@1>`, owner), /lower role/, command);
  }
  assert.equal(s.log.length, 0);
  assert.match(await tryIt(admin, "!timeout <@1> 9999", ben), /1440/);
  await tryIt(owner, "!timeout <@1> 30 too loud", ben);
  assert.deepEqual(s.log, [["timeout", "Ben", 30 * 60_000, "too loud"]]);
  assert.equal(await tryIt(ben, "!constructor"), undefined);
  const handle = createCommands(s);
  const twice = s.message(ben, "!help");
  await handle(twice);
  await handle(twice);
  assert.match(twice.replies[1], /Wait a few seconds/);
});

test("muting puts roles away and gives them back, even after a restart", async () => {
  const folder = temporary();
  const s = pretendServer(folder);
  const { ana, ben } = s.people;
  await s.moderation.mute(ana, "test");
  assert.deepEqual(roleIds(ana), ["boost", "muted"]);
  await assert.rejects(s.moderation.mute(ana, "again"), /already muted/);
  assert.deepEqual(createStore(folder).savedRoles(ana.id), ["member", "artist"]);
  await s.moderation.unmute(ana);
  assert.deepEqual(roleIds(ana), ["artist", "boost", "member"]);
  ben.unmanageable = true;
  await assert.rejects(s.moderation.mute(ben, "test"));
  assert.equal(s.store.savedRoles(ben.id), undefined);
});

test("the week ends with a post, a new winner and a fresh count", async () => {
  const s = pretendServer(temporary());
  const { ana, ben, cleo } = s.people;
  for (let i = 0; i < 3; i++) s.store.count(ben.id);
  s.store.count(ana.id);
  s.breakChannels(true);
  await assert.rejects(endWeek(s));
  assert.equal(s.store.total(), 4, "counts must stay when the post fails");
  s.breakChannels(false);
  assert.equal(await endWeek(s), true);
  assert.deepEqual(s.sent[0][1].allowedMentions, { users: [ben.id, ana.id] });
  assert.ok(ben.roles.cache.has("winner") && !cleo.roles.cache.has("winner"));
  assert.equal(s.store.total(), 0);
  assert.equal(await endWeek(s), false);
});

test("the dashboard is closed without a session", async (t) => {
  const s = pretendServer(temporary());
  const open = async (password) => {
    const server = createWeb({ ...s, config: { ...s.config, password } }).listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    t.after(() => server.close());
    return (route, method = "GET", body, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${route}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });
  };
  const { ana, owner } = s.people;
  const closed = async (call, headers) => {
    for (const [route, method] of [["/api/overview"], ["/api/announcement", "POST"], ["/api/end-week", "POST"], [`/api/members/${ana.id}/ban`, "POST"], ["/api/anything"]]) assert.equal((await call(route, method, method && {}, headers)).status, 401, route);
  };

  for (const weak of [undefined, "", "admin123"]) {
    const call = await open(weak);
    await closed(call);
    assert.equal((await call("/api/session", "POST", { password: weak ?? "undefined" })).status, 503);
  }

  const call = await open("only-for-this-test");
  await closed(call);
  await closed(call, { Cookie: `leaderboard-session=9999999999999.${"0".repeat(64)}` });
  await closed(call, { Authorization: "Bearer only-for-this-test" });
  assert.equal((await call("/api/session", "POST", { password: ["only-for-this-test"] })).status, 401);
  const signedIn = await call("/api/session", "POST", { password: "only-for-this-test" });
  assert.match(signedIn.headers.get("set-cookie"), /HttpOnly.*SameSite=Strict/);
  const Cookie = signedIn.headers.get("set-cookie").split(";")[0];
  await closed(await open("a-different-password"), { Cookie });

  const overview = await (await call("/api/overview", "GET", undefined, { Cookie })).json();
  assert.equal(overview.members.length, 7);
  assert.equal((await call(`/api/members/${ana.id}/timeout`, "POST", { minutes: 5 }, { Cookie })).status, 200);
  assert.equal((await call(`/api/members/${owner.id}/ban`, "POST", {}, { Cookie })).status, 400);
  assert.equal((await call(`/api/members/${ana.id}/delete`, "POST", {}, { Cookie })).status, 400);
  assert.deepEqual(s.log.map(([action, name]) => [action, name]), [["timeout", "Ana"]]);
  assert.equal((await call("/api/announcement", "POST", { channel: "leaderboard", message: "Hello" }, { Cookie })).status, 200);
  assert.equal((await call("/api/announcement", "POST", { channel: "nowhere", message: "Hello" }, { Cookie })).status, 400);

  let last;
  for (let i = 0; i < 9; i++) last = await call("/api/session", "POST", { password: "guess" });
  assert.equal(last.status, 429);
});
