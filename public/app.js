const $ = (selector) => document.querySelector(selector);
const el = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? "", textContent: text ?? "" });
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const SHOWN = 30;
let data = null;

async function call(path, method = "GET", body) {
  const response = await fetch(`/api${path}`, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const answer = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/session") show(false);
  if (!response.ok) throw new Error(answer.error ?? "Something went wrong. Try again.");
  return answer;
}

function show(inside) {
  $("#sign-in").hidden = inside;
  $("#inside").hidden = !inside;
  if (!inside) $("#password").focus();
}

function say(text, bad = false) {
  const note = $("#notice");
  note.textContent = text;
  note.className = `note ${bad ? "bad" : "ok"}`;
  note.hidden = !text;
  if (text) note.scrollIntoView({ block: "nearest" });
}

function ask({ title, text, yes, fields = false, minutes = false }) {
  const dialog = $("dialog");
  $("#ask-title").textContent = title;
  $("#ask-text").textContent = text;
  $("#ask-fields").hidden = !fields;
  $("#ask-minutes").hidden = !minutes;
  $("#minutes").disabled = !minutes;
  $("#reason").value = "";
  dialog.querySelector("button.main").textContent = yes;
  dialog.returnValue = "no";
  dialog.showModal();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes" ? { reason: $("#reason").value, ...(minutes ? { minutes: Number($("#minutes").value) } : {}) } : null), { once: true }));
}

const ACTIONS = {
  timeout: { label: "Time out", title: (name) => `Time out ${name}?`, text: "They cannot write or talk until the time is over.", done: (name) => `${name} is timed out.`, minutes: true },
  mute: { label: "Mute", title: (name) => `Mute ${name}?`, text: "Their roles are put away and come back when you unmute them.", done: (name) => `${name} is muted.` },
  unmute: { label: "Unmute", title: (name) => `Unmute ${name}?`, text: "They get their roles back.", done: (name) => `${name} is unmuted.`, plain: true },
  kick: { label: "Kick", title: (name) => `Kick ${name}?`, text: "They leave the server, but can join again with an invite.", done: (name) => `${name} was kicked.` },
  ban: { label: "Ban", title: (name) => `Ban ${name}?`, text: "They leave the server and cannot join again until you unban them.", done: (name) => `${name} was banned.` },
};

async function act(member, action) {
  const kind = ACTIONS[action];
  const answer = await ask({ title: kind.title(member.name), text: kind.text, yes: kind.label, fields: !kind.plain, minutes: kind.minutes });
  if (!answer) return;
  try {
    await call(`/members/${member.id}/${action}`, "POST", answer);
    await load();
    say(kind.done(member.name));
  } catch (error) {
    say(error.message, true);
  }
}

function drawMembers() {
  const wanted = $("#search").value.trim().toLowerCase();
  const found = data.members.filter((member) => !wanted || member.name.toLowerCase().includes(wanted) || member.username.toLowerCase().includes(wanted) || member.id === wanted);
  $("#members").replaceChildren(...found.slice(0, SHOWN).map((member) => {
    const row = el("li");
    const who = el("div", "who");
    who.append(el("b", "", member.name), el("span", "", member.bot ? "Bot" : `@${member.username}${member.owner ? ", server owner" : ""}`));
    row.append(who);
    if (!member.bot && !member.owner) {
      const buttons = el("div", "acts");
      for (const action of ["timeout", member.muted ? "unmute" : "mute", "kick", "ban"]) {
        const button = el("button", "", ACTIONS[action].label);
        button.setAttribute("aria-label", `${ACTIONS[action].label} ${member.name}`);
        button.addEventListener("click", () => act(member, action));
        buttons.append(button);
      }
      row.append(buttons);
    }
    return row;
  }));
  $("#more").textContent = !found.length ? "Nobody by that name." : found.length > SHOWN ? `Showing ${SHOWN} of ${found.length}. Search to find the others.` : "";
}

async function load() {
  data = await call("/overview");
  show(true);
  $("#server").textContent = data.server;
  const [first, second] = data.ranking;
  $("#headline").textContent = !first ? "No messages yet this week" : second?.messages === first.messages ? "It’s a tie at the top" : `${first.name} is in the lead`;
  $("#under").textContent = `${plural(data.messages, "message")} this week from ${plural(data.ranking.length, "person").replace("persons", "people")}.`;
  const best = first?.messages ?? 1;
  $("#ranks").replaceChildren(...data.ranking.slice(0, 10).map((entry) => {
    const row = el("li");
    const bar = el("meter");
    Object.assign(bar, { min: 0, max: best, value: entry.messages });
    bar.setAttribute("aria-hidden", "true");
    row.append(el("b", "", entry.name), el("span", "", entry.messages.toLocaleString()), bar);
    return row;
  }));
  $("#end-week").disabled = !first;
  drawMembers();
}

$("#sign-in form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const problem = $("#sign-in .note");
  try {
    await call("/session", "POST", { password: $("#password").value });
    problem.hidden = true;
    $("#password").value = "";
    show(true);
    await load();
  } catch (error) {
    if ($("#sign-in").hidden) return say(error.message, true);
    problem.textContent = error.message;
    problem.hidden = false;
  }
});
$("#sign-out").addEventListener("click", async () => {
  await call("/session", "DELETE").catch(() => {});
  location.reload();
});
$("#search").addEventListener("input", drawMembers);
$("#end-week").addEventListener("click", async () => {
  if (!(await ask({ title: "Post the leaderboard now?", text: "It goes to the leaderboard channel, the winner gets the role, and counting starts again from zero.", yes: "Post it" }))) return;
  try {
    await call("/end-week", "POST");
    await load();
    say("Posted. Counting starts again from zero.");
  } catch (error) {
    say(error.message, true);
  }
});
$("#say").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await call("/announcement", "POST", { channel: $("#channel").value, message: $("#message").value });
    $("#message").value = "";
    say("Your announcement is posted.");
  } catch (error) {
    say(error.message, true);
  }
});

load().catch((error) => {
  if (!$("#sign-in").hidden) return;
  show(true);
  $("#headline").textContent = "Can’t load the server";
  say(error.message, true);
});
setInterval(() => {
  if (!document.hidden && !$("#inside").hidden && !$("dialog").open) load().catch(() => {});
}, 30_000);
