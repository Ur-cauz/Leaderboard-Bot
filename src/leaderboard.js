import { EmbedBuilder } from "discord.js";

const MEDALS = ["🥇", "🥈", "🥉"];

async function moveWinnerRole(guild, roleId, winnerId) {
  if (!roleId) return;
  await guild.members.fetch(); // role.members only knows members that were loaded
  const role = await guild.roles.fetch(roleId);
  if (!role) throw new Error("The winner role does not exist.");
  for (const member of role.members.values()) if (member.id !== winnerId) await member.roles.remove(roleId);
  await guild.members.cache.get(winnerId)?.roles.add(roleId);
}

/** Posts the week's top ten, moves the winner role and starts counting from zero. Returns false when there was nothing to post. */
export async function endWeek({ client, store, config }) {
  const channel = await client.channels.fetch(config.leaderboardChannel);
  const top = store.ranking().slice(0, 10);
  if (!top.length) {
    await channel.send("No messages were counted this week.");
    return false;
  }

  const lines = top.map(({ id, messages }, i) => `${MEDALS[i] ?? `**${i + 1}.**`} <@${id}>: **${messages}** ${messages === 1 ? "message" : "messages"}`);
  await channel.send({
    content: `This week's most active: ${top.slice(0, 3).map(({ id }) => `<@${id}>`).join(", ")}`,
    embeds: [new EmbedBuilder().setTitle("Weekly leaderboard").setColor("Gold").setDescription(lines.join("\n")).setFooter({ text: `${store.total()} messages in total. Counting starts again now.` }).setTimestamp()],
    allowedMentions: { users: top.slice(0, 3).map(({ id }) => id) },
  });
  store.reset();
  await moveWinnerRole(channel.guild, config.winnerRole, top[0].id).catch((error) => console.error(`Could not move the winner role: ${error.message}`));
  return true;
}
