// The dashboard with a made-up server: npm run preview. The password is "sample-password". Nothing reaches Discord.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createWeb } from "../src/web.js";
import { pretendServer } from "./pretend.js";

const sample = pretendServer(fs.mkdtempSync(path.join(os.tmpdir(), "leaderboard-")));
const { ana, ben, cleo, mod, admin, owner } = sample.people;
for (const [member, messages] of [[ana, 412], [mod, 356], [cleo, 201], [ben, 148], [admin, 61], [owner, 9]]) for (let i = 0; i < messages; i++) sample.store.count(member.id);
createWeb({ ...sample, config: { ...sample.config, password: "sample-password" } }).listen(3000, "127.0.0.1", () => console.log("http://localhost:3000"));
