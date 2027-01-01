# Horizon Discord Bot

A Discord bot designed to share high scores and new level notifications from the **Horizon** Sonolus community server to a paired Discord community.

## Features

-   **New Level Notifications**: Automatically posts when a new level is uploaded to the server.
-   **High Score Notifications**: Automatically posts when a new high score (top 3 by default, configurable) is achieved on any level.
-   **Contest Leaderboards**: Includes the `/challenge-replays <level-id>` slash command for server moderators to manually pull and rank the top individual performances on a specific level.
-   **Chart ID fields**: Commands that take a level, replay, or cosmetic ID accept either the raw ID or a Coconut/Sonolus object link. Administrators can update a chart's difficulty rating with `/change-level` and replace a chart file with `/change-chart`.
-   **Post a chart**: Any Discord user can post a new chart with `/upload-chart`. The bot uses that user's own Sonolus session, and starts the existing login flow if they are not signed in. `description` is required. Optional tag options replace freeform tag entry, and optional `skin`, `background`, `sfx`, `particle`, and `private` fields can link cosmetics and set the chart Private flag.
-   **Review actions**: Administrators can right-click a submission announcement and use **Approve** or **Reject**. Administrators can also right-click a chart message and use **Vanilla** or **Chocolate** to toggle that tag. The two tags stay mutually exclusive.

-   **Chart review posts**: Chart review thread posts include a short Aurora Eclipse editor link, such as `https://aurora-eclipse-editor.apps.grok.bot/?level=131`. Cosmetic review posts do not.
-   **Cosmetic review posts**: Non-chart submissions include their thumbnail. Backgrounds also include the background image.
-   **BGM downloads**: `/metadata` provides the BGM as `Song - Artist` with the correct file extension.
-   **Download a chart**: Any Discord user can run `/download-chart` with a chart ID or Coconut/Sonolus chart link. The bot replies with the gzip chart data and the BGM, both named `Song - Artist`, using the same BGM extension detection as `/metadata`.
-   **State Tracking**: Remembers the last checked level and replay to avoid duplicate posts.
-   **Chart of the month**: At 23:59 Europe/Bucharest on the first day of each month, posts the previous month's nominated charts in the announcements channel and creates a Reveal at End EasyPoll, so vote counts stay hidden until the poll closes. The first message is the full numbered list, with each chart link wrapped in `<>` so Discord does not embed it. After that list, the bot posts the same charts as raw links in packs of 5 so every chart can embed. Then it creates the EasyPoll. Charts announced in `#chart-releases` from the start of the voting month through that moment are nominated, including charts approved on the first day of the next month. Charts by Mama Madara#1616115 and Blushing Boo#573281 are skipped. Administrators can run `/chart-of-the-month` to start that same sequence immediately. The reply is private and reports the charts found, whether the link message was posted, the poll id, or the exact error. If a poll for that voting month is already saved, the command does not create a second one. Pass optional `override: true` (default `false`) to ignore that saved poll, post the chart list and embed packs again, create a new EasyPoll, and replace the saved poll id.

## Prerequisites

-   [Node.js](https://nodejs.org/) (v18 or later recommended)
-   npm (comes with Node.js)

## Setup

1.  **Clone the repository**:
    ```bash
    git clone <repository-url>
    cd discord-community-horizon-bot
    ```

2.  **Install dependencies**:
    ```bash
    npm install
    ```

3.  **Configuration**:
    Copy the example config file:
    ```bash
    cp config.example.json config.json
    ```
    Edit `config.json` with your details:
    *   `token`: Your Discord Bot Token (see below).
    *   `levelChannels`: Array of Channel IDs to post new levels to.
    *   `replayChannels`: Array of Channel IDs to post high scores to.
    *   `serverUrl`: URL of the Sonolus server (e.g., `https://coconut.sonolus.com/horizon`).
    *   `leaderboard`: The leaderboard type to track (e.g., `arcade-accuracy`).
    *   `top` (Optional): Number of top records to track (default: 3). If set to 10, any new score entering the top 10 will trigger a notification.
    *   `interval`: Check interval in milliseconds (default: 30000 = 30 seconds).
    *   `easyPollApiKey`: Your EasyPoll API key for the monthly Chart of the month poll. Copy this field from `config.example.json` into `config.json`. Do not commit `config.json`.
    *   `chartOfMonth` (Optional): Channel IDs and excluded authors for the monthly poll. Defaults are the Aurora announcements channel `1398304136482656266`, `#chart-releases` `1398471274917003334`, and the two excluded authors above.

### EasyPoll API key

Create the key at [EasyPoll API Keys](https://easypoll.com/dashboard/@me/api-keys) while signed in as a Discord account that has Manage Server or Administrator on the server, then paste it into `easyPollApiKey` in `config.json`. EasyPoll and that account must be able to post in the announcements channel.

The bot also needs permission to read message history in `#chart-releases`, so it can collect charts announced before this feature was deployed. After changing `config.json`, restart the bot.

## Discord Bot Setup

1.  Go to the [Discord Developer Portal](https://discord.com/developers/applications).
2.  Create a **New Application**.
3.  Under **Bot**, generate a **Token** and paste it into `config.json`.
4.  Invite the bot to your server using the **OAuth2** or **Installation** tab.
    *   **Required Scopes**: Ensure `bot` and `applications.commands` are checked so the bot can register slash commands.
    *   **Required Permissions**: `Send Messages`, `View Channels`, `Read Message History`, `Embed Links`, and `Use Slash Commands`.

## Running the Bot

You can use the included helper script to build and run the bot easily:

```bash
./run.sh
```

Or manually:

```bash
npm run build
node dist/index.js
```

## State Management

The bot stores its state in the `state/` directory.
-   `state/replay.json`: Stores the ID of the last checked replay. Lower this number to force the bot to re-check older replays.
-   `state/levels/`: Stores empty files for each level seen. Delete specific files to force the bot to repost those levels.
-   `state/chart-of-month.json`: Records chart announcements and the EasyPoll id for each voting month, so a restart cannot create a second poll. An administrator can run `/chart-of-the-month` with `override: true` to post that month again and replace the saved poll id.
