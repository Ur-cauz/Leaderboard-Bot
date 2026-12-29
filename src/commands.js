import { EmbedBuilder } from "discord.js";

import { endWeek } from "./leaderboard.js";
import { mayActOn, Refusal } from "./moderation.js";

export const PREFIX = "!";
const COOLDOWN_MS = 3000;

export function createCommands(context) {
  const { client, store, config, moderation } = context;
  const lastUsed = new Map();

  const log = async (title, message, fields) => {
    if (!config.logsChannel) return;
    const embed = new EmbedBuilder().setTitle(title).setColor("Orange").setTimestamp()
      .addFields(...Object.entries({ ...fields, Moderator: message.author.tag }).map(([name, value]) => ({ name, value: String(value).slice(0, 1000), inline: name !== "Reason" })));
    await client.channels.fetch(config.logsChannel).then((channel) => channel.send({ embeds: [embed] })).catch((error) => console.error(`Could not write to the logs channel: ${error.message}`));
  };

  // The commands that act on one mentioned member all work the same way.
  const onMember = (permission, action, done, extra = false) => ({
    permission,
    async run(message, args) {
      const member = message.mentions.members.first();
      if (!member) throw new Refusal("Mention the member, like `@name`.");
      if (!mayActOn(message.member, member)) throw new Refusal("You can only do that to someone with a lower role than yours.");
      const rest = args.filter((word) => !/^<@!?\d+>$/.test(word));
      const minutes = extra && /^\d+$/.test(rest[0] ?? "") ? Number(rest.shift()) : undefined;
      const reason = rest.join(" ").slice(0, 400) || "No reason given";
      await moderation[action](member, reason, minutes);
      const what = `${done} ${member.user.tag}${extra ? ` for ${minutes ?? 10} minutes` : ""}`;
      await message.reply(`${what}.`);
      await log(what, message, { Member: member.id, Reason: reason });
    },
  });

  const commands = {
    kick: onMember("KickMembers", "kick", "Kicked"),
    ban: onMember("BanMembers", "ban", "Banned"),
    timeout: onMember("ModerateMembers", "timeout", "Timed out", true),
    untimeout: onMember("ModerateMembers", "untimeout", "Ended the timeout of"),
    mute: onMember("ModerateMembers", "mute", "Muted"),
    unmute: onMember("ModerateMembers", "unmute", "Unmuted"),
    unban: {
      permission: "BanMembers",
      async run(message, [id]) {
        if (!/^\d{17,20}$/.test(id ?? "")) throw new Refusal("Give the user ID, like `!unban 123456789012345678`.");
        await message.guild.members.unban(id);
        await message.reply("Unbanned.");
        await log("Unbanned a member", message, { Member: id });
      },
    },
    clear: {
      permission: "ManageMessages",
      async run(message, [text]) {
        const amount = Number(text);
        if (!Number.isInteger(amount) || amount < 1 || amount > 100) throw new Refusal("Give a number from 1 to 100.");
        const deleted = await message.channel.bulkDelete(amount, true); // Discord refuses messages older than 14 days
        const note = await message.channel.send(`Deleted ${deleted.size} messages.`);
        setTimeout(() => note.delete().catch(() => {}), 4000);
        await log("Deleted messages", message, { Channel: message.channel.name, Amount: deleted.size });
      },
    },
    endweek: {
      permission: "Administrator",
      async run(message) {
        await endWeek(context);
        await message.react("✅");
      },
    },
    suggestion: {
      async run(message, args) {
        const text = args.join(" ");
        if (!text) throw new Refusal("Write your idea after the command, like `!suggestion a movie night`.");
        if (text.length > 1000) throw new Refusal("Keep it under 1000 characters.");
        if (!config.suggestionsChannel) throw new Refusal("There is no suggestions channel yet.");
        const channel = await client.channels.fetch(config.suggestionsChannel);
        const post = await channel.send({ embeds: [new EmbedBuilder().setTitle("New suggestion").setColor("Yellow").setDescription(text).setAuthor({ name: message.member.displayName, iconURL: message.author.displayAvatarURL() }).setTimestamp()] });
        await post.react("✅");
        await post.react("❌");
        await message.delete().catch(() => {});
      },
    },
    help: {
      async run(message) {
        const can = (permission) => message.member.permissions.has(permission);
        const lines = ["`!suggestion <text>` share an idea"];
        if (can("KickMembers")) lines.push("`!kick @name [reason]`");
        if (can("BanMembers")) lines.push("`!ban @name [reason]`", "`!unban <user ID>`");
        if (can("ModerateMembers")) lines.push("`!timeout @name [minutes] [reason]`, `!untimeout @name`", "`!mute @name [reason]`, `!unmute @name`");
        if (can("ManageMessages")) lines.push("`!clear <1 to 100>` delete messages");
        if (can("Administrator")) lines.push("`!endweek` post the leaderboard now and start again from zero");
        await message.reply({ embeds: [new EmbedBuilder().setTitle("Commands you can use").setColor("Blue").setDescription(lines.join("\n"))] });
      },
    },
  };

  return async function handle(message) {
    if (message.author.bot || !message.guild) return;
    store.count(message.author.id);
    if (!message.content.startsWith(PREFIX)) return;

    const [name, ...args] = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const command = Object.hasOwn(commands, name.toLowerCase()) ? commands[name.toLowerCase()] : null;
    if (!command) return;

    try {
      const key = `${message.author.id} ${name.toLowerCase()}`;
      if (Date.now() - (lastUsed.get(key) ?? 0) < COOLDOWN_MS) throw new Refusal("Wait a few seconds, then try again.");
      lastUsed.set(key, Date.now());
      if (command.permission && !message.member.permissions.has(command.permission)) throw new Refusal("You do not have permission to do that.");
      await command.run(message, args);
    } catch (error) {
      if (!(error instanceof Refusal)) console.error(`!${name} failed: ${error.message}`);
      await message.reply(error instanceof Refusal ? error.message : "That did not work. Check that my role is above theirs and that I have the right permissions.").catch(() => {});
    }
  };
}
