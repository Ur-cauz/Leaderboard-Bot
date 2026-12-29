import fs from "node:fs";
import path from "node:path";

/** Message counts and the roles of muted members, kept in two small JSON files. */
export function createStore(folder, { oldFile } = {}) {
  const files = { counts: path.join(folder, "leaderboard.json"), mutes: path.join(folder, "mutes.json") };
  fs.mkdirSync(folder, { recursive: true });

  const read = (file) => {
    if (!file || !fs.existsSync(file)) return {};
    try {
      return JSON.parse(fs.readFileSync(file, "utf8") || "{}");
    } catch {
      // Keep a broken file for a person to look at, instead of overwriting it.
      fs.renameSync(file, `${file}.broken-${Date.now()}`);
      console.error(`${file} could not be read. It was renamed and a new one was started.`);
      return {};
    }
  };
  // Write beside the file first, so a crash cannot leave half a file.
  const write = (file, value) => {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  };

  let counts = read(fs.existsSync(files.counts) ? files.counts : oldFile);
  const mutes = read(files.mutes);
  let changed = false;

  return {
    count(userId) {
      counts[userId] = (counts[userId] ?? 0) + 1;
      changed = true;
    },
    ranking: () => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([id, messages]) => ({ id, messages })),
    total: () => Object.values(counts).reduce((sum, n) => sum + n, 0),
    reset() {
      counts = {};
      changed = true;
      this.save();
    },
    save() {
      if (!changed) return;
      write(files.counts, counts);
      changed = false;
    },
    savedRoles: (userId) => mutes[userId],
    // Saved at once: if the bot stops while someone is muted, their roles must not be lost.
    saveRoles(userId, roles) {
      mutes[userId] = roles;
      write(files.mutes, mutes);
    },
    forgetRoles(userId) {
      delete mutes[userId];
      write(files.mutes, mutes);
    },
  };
}
