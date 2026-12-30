# Leaderboard Bot

Counts who talks the most in a Discord server and calls out the top ten every Sunday at midnight. First place gets a role, then everyone goes back to zero.

It handles the everyday moderation too, takes suggestions people can vote on, and has a small web dashboard. One bot looks after one server.

![The dashboard, with Ana leading this week](docs/dashboard.png)

(Ana and the others are made up.)

## Commands

Everyone can use `!help` and `!suggestion <text>`. The rest follow your Discord permissions, and only work on people whose role is below yours.

| Command | Needs |
|---|---|
| `!kick @name [reason]` | Kick Members |
| `!ban @name [reason]`, `!unban <user ID>` | Ban Members |
| `!timeout @name [minutes] [reason]`, `!untimeout @name` | Moderate Members |
| `!mute @name [reason]`, `!unmute @name` | Moderate Members |
| `!clear <1 to 100>` | Manage Messages |
| `!endweek` | Administrator |

`!mute` takes someone's roles away and `!unmute` gives them back, even if the bot restarted in between. `!endweek` posts the leaderboard right now instead of waiting for Sunday.

## Running it

Make a bot in the [Discord developer portal](https://discord.com/developers/applications) and turn on **Server Members Intent** and **Message Content Intent**, both under **Bot**. Invite it with permission to manage roles, channels and messages, and to kick, ban and time out members. Its own role has to sit above the ones it hands out.

With Node.js 20 or newer:

```bash
npm install
cp .env.example .env   # fill this in
npm start
```

The dashboard is on `http://localhost:3000`. It won't let anyone in until you set a `DASHBOARD_PASSWORD` of 12 characters or more. Put it behind HTTPS if you want to open it from outside your own network.

Just want a look? `npm run preview` opens the dashboard with a fake server, no Discord needed. The password is `sample-password`. `npm test` runs the tests.
