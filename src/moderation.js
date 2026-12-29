/** A problem that is safe and useful to show to the person who asked. */
export class Refusal extends Error {}

const MAX_TIMEOUT_MINUTES = 1440;

/** You can only act on people below you. The server owner can act on everyone else. */
export function mayActOn(actor, target) {
  const owner = target.guild.ownerId;
  if (target.id === actor.id || target.id === owner) return false;
  return actor.id === owner || actor.roles.highest.position > target.roles.highest.position;
}

async function findMuteRole(guild, create) {
  const existing = guild.roles.cache.find((role) => role.name === "Muted");
  if (existing || !create) return existing;
  const role = await guild.roles.create({ name: "Muted", color: "Grey", permissions: [] });
  for (const channel of guild.channels.cache.values()) {
    await channel.permissionOverwrites?.edit(role, { SendMessages: false, Speak: false, AddReactions: false }).catch((error) => console.error(`Could not block the Muted role in ${channel.name}: ${error.message}`));
  }
  return role;
}

const split = (member) => {
  const roles = [...member.roles.cache.values()].filter((role) => role.id !== member.guild.id);
  // Discord does not let anyone remove managed roles, such as the one for boosting the server.
  return { managed: roles.filter((role) => role.managed).map((role) => role.id), own: roles.filter((role) => !role.managed).map((role) => role.id) };
};

export function createModeration(store) {
  return {
    kick: (member, reason) => member.kick(reason),
    ban: (member, reason) => member.ban({ reason }),
    async timeout(member, reason, minutes = 10) {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_TIMEOUT_MINUTES) throw new Refusal("Choose between 1 and 1440 minutes (24 hours).");
      await member.timeout(minutes * 60_000, reason);
    },
    untimeout: (member) => member.timeout(null),
    async mute(member, reason) {
      if (store.savedRoles(member.id)) throw new Refusal("They are already muted.");
      const role = await findMuteRole(member.guild, true);
      const { managed, own } = split(member);
      store.saveRoles(member.id, own.filter((id) => id !== role.id));
      try {
        await member.roles.set([...managed, role.id], reason);
      } catch (error) {
        store.forgetRoles(member.id);
        throw error;
      }
    },
    async unmute(member) {
      const saved = store.savedRoles(member.id);
      if (!saved) throw new Refusal("They were not muted by this bot.");
      const role = await findMuteRole(member.guild, false);
      const stillThere = saved.filter((id) => id !== role?.id && member.guild.roles.cache.has(id));
      await member.roles.set([...split(member).managed, ...stillThere]);
      store.forgetRoles(member.id);
    },
  };
}
