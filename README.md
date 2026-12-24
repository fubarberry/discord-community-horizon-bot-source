# Horizon Discord Bot

A Discord bot designed to share high scores and new level notifications from the **Horizon** Sonolus community server to a paired Discord community.

## Features

-   **New Level Notifications**: Automatically posts when a new level is uploaded to the server.
-   **High Score Notifications**: Automatically posts when a new high score (top 3 by default, configurable) is achieved on any level.
-   **Contest Leaderboards**: Includes the `/challenge-replays <level-id>` slash command for server moderators to manually pull and rank the top individual performances on a specific level.
-   **Chart ID fields**: Commands that take a level, replay, or cosmetic ID accept either the raw ID or a Coconut/Sonolus object link. Administrators can update a chart's difficulty rating with `/change-level` and replace a chart file with `/change-chart`.
-   **Post a chart**: Any Discord user can post a new chart with `/upload-chart`. The bot uses that user's own Sonolus session, and starts the existing login flow if they are not signed in. `description` is required. Optional tag options replace freeform tag entry, and optional `skin`, `background`, `sfx`, `particle`, and `private` fields can link cosmetics and set the chart Private flag.
-   **Review actions**: Administrators can right-click a submission announcement and use **Approve** or **Reject**. Administrators can also right-click a chart message and use **Vanilla** or **Chocolate** to toggle that tag. The two tags stay mutually exclusive.

-   **Cosmetic review posts**: Non-chart submissions include their thumbnail. Backgrounds also include the background image.
-   **BGM downloads**: `/metadata` provides the BGM as `Song - Artist` with the correct file extension.
-   **State Tracking**: Remembers the last checked level and replay to avoid duplicate posts.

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

## Discord Bot Setup

1.  Go to the [Discord Developer Portal](https://discord.com/developers/applications).
2.  Create a **New Application**.
3.  Under **Bot**, generate a **Token** and paste it into `config.json`.
4.  Invite the bot to your server using the **OAuth2** or **Installation** tab.
    *   **Required Scopes**: Ensure `bot` and `applications.commands` are checked so the bot can register slash commands.
    *   **Required Permissions**: `Send Messages`, `View Channels`, `Embed Links`, and `Use Slash Commands`.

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
