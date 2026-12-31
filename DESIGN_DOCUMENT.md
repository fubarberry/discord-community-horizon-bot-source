# System Architecture & Meta Design Document
## Discord Community Horizon Bot (Sonolus Horizon Bot)

This document provides a comprehensive technical overview of the Horizon Bot codebase, its architecture, component relationships, data flows, and maintenance guides. It is designed to serve as a primary reference for developers maintaining, troubleshooting, or extending the bot.

---

## 1. System Overview

The **Horizon Bot** is a specialized Discord bot tailored for the Sonolus rhythm game ecosystem (specifically Horizon servers). Its primary responsibilities include:

1. **Automated Chart Announcements**: Polling the Sonolus API for newly published levels, automatically validating and sorting their tags into standard groups, calculating level stats (note count, duration, BPMs), and broadcasting rich visual announcement embeds with custom cover art to Discord channels.
2. **Review Forum Automation**: Managing community chart review submissions by automatically creating and synchronizing Discord Forum threads for levels undergoing review, fuzzy-matching level authors to Discord server members for mention pings, and archiving threads when charts leave the review queue.
3. **Replay & Leaderboard Tracking**: Monitoring newly uploaded game replays, evaluating player accuracy down to sub-millisecond precision (Perfect+, accuracy offsets, grade tiers), and posting leaderboard record breaks to replay channels.
4. **Moderation & Chart Maintenance Commands**: Providing administrative slash commands to probe level media metadata (`/metadata` via `ffprobe`), convert variable bitrate audio to Constant Bitrate (`/fixbitrate` via `ffmpeg`), edit level gameplay parameters (`/change-hp`), update a chart's difficulty rating (`/change-level`), replace a chart's LevelData file (`/change-chart`), batch-standardize chart tags (`/fixtags`), and link Discord accounts to Sonolus profiles (`/link`). Any Discord user can post a new chart with `/upload-chart`; the bot posts with that user's own Sonolus session and starts the existing login flow if they are not signed in. Message context-menu commands **Approve** and **Reject** submit the live Sonolus review actions for charts, skins, backgrounds, SFX, and particles. Administrators can right-click a chart message and use **Vanilla** or **Chocolate** to toggle that tag while keeping the two mutually exclusive. Slash commands that take a level or replay ID also accept a Coconut/Sonolus object link, parsed by the shared helper in `src/objectId.ts`. `/metadata` includes a BGM download named `Song - Artist` with the correct file extension. Any Discord user can download a chart with `/download-chart`; the bot replies with the gzip chart data and the BGM, both named `Song - Artist`, using the same BGM extension detection as `/metadata`.

---

## 2. High-Level Architecture & Component Map

```mermaid
graph TD
    subgraph Discord ["Discord Gateway & REST API"]
        DC_Events[Gateway Events / InteractionCreate]
        DC_Channels[Announcement Channels]
        DC_Forums[Review Forum Channels]
        DC_Replays[Replay Channels]
    end

    subgraph Core ["Horizon Bot Core (Node.js / TypeScript)"]
        Index["src/index.ts (Bootstrap)"]
        Commands["src/commands.ts (Slash Command Dispatcher)"]
        LevelsWorker["src/levels.ts (updateLevels & updateReviewLevels)"]
        ReplaysWorker["src/replays.ts (updateReplays)"]
        Auth["src/auth.ts (Sonolus Auth & QR)"]
        Client["src/client.ts (Sonolus REST Client)"]
        State["src/state.ts (Disk Persistence Layer)"]
        Utils["src/utils.ts & localize.ts"]
    end

    subgraph CommandHandlers ["Command Implementations"]
        Cmd_Meta["src/metadataCommand.ts (/metadata)"]
        Cmd_Download["src/downloadChartCommand.ts (/download-chart)"]
        Cmd_Bitrate["src/fixBitrateCommand.ts (/fixbitrate)"]
        Cmd_HP["src/changeHpCommand.ts (/change-hp)"]
        Cmd_Level["src/changeLevelCommand.ts (/change-level)"]
        Cmd_Chart["src/changeChartCommand.ts (/change-chart)"]
        Cmd_Post["src/postChartCommand.ts (/upload-chart)"]
        Cmd_Tags["src/fixTagsCommand.ts (/fixtags)"]
        Cmd_Replay["src/replayCommand.ts (/replay)"]
        Cmd_Challenge["src/commands.ts (/challenge-replays)"]
        Cmd_Link["src/linkCommand.ts (/link)"]
        Cmd_QR["src/qrCommand.ts (/qr)"]
    end

    subgraph ExternalServices ["External Services & System Tools"]
        SonolusAPI["Sonolus Horizon Server API"]
        SonolusAuth["Sonolus Web Auth Endpoint"]
        FFmpeg["FFmpeg & FFprobe (CLI)"]
    end

    subgraph DiskState ["Disk Storage (./state/)"]
        State_Levels["state/levels/*"]
        State_Review["state/review_levels/*"]
        State_Replay["state/replay.json"]
        State_Users["state/users.json"]
        State_Sessions["state/sessions.json"]
    end

    Index --> Commands
    Index --> LevelsWorker
    Index --> ReplaysWorker

    LevelsWorker --> Client
    LevelsWorker --> State
    LevelsWorker --> Utils
    LevelsWorker --> Cmd_Tags
    LevelsWorker --> DC_Channels
    LevelsWorker --> DC_Forums

    ReplaysWorker --> Client
    ReplaysWorker --> State
    ReplaysWorker --> Utils
    ReplaysWorker --> DC_Replays

    DC_Events --> Commands
    Commands --> Cmd_Meta
    Commands --> Cmd_Download
    Commands --> Cmd_Bitrate
    Commands --> Cmd_HP
    Commands --> Cmd_Level
    Commands --> Cmd_Chart
    Commands --> Cmd_Post
    Commands --> Cmd_Tags
    Commands --> Cmd_Replay
    Commands --> Cmd_Challenge
    Commands --> Cmd_Link
    Commands --> Cmd_QR

    CommandHandlers --> Client
    CommandHandlers --> Auth
    CommandHandlers --> State
    CommandHandlers --> Utils

    Client --> SonolusAPI
    Auth --> SonolusAuth
    Cmd_Meta --> FFmpeg
    Cmd_Bitrate --> FFmpeg

    State --> DiskState
```

---

## 3. Directory & File Breakdown

```
├── config.json               # Local bot configuration (API keys, tokens, channels, tag rules)
├── config.example.json       # Template configuration
├── package.json              # Dependencies and scripts (tsc build, etc.)
├── state/                    # Runtime state persisted to disk
│   ├── levels/               # Files tracking posted level names (e.g. `coconut-aurora-eclipse-102`)
│   ├── review_levels/        # JSON files tracking active review thread IDs and hashes
│   ├── replay.json           # High-water mark integer for posted replays
│   ├── users.json            # Sonolus username -> Discord user ID mappings
│   └── sessions.json         # Discord user ID -> Sonolus session token & expiry
├── src/
│   ├── index.ts              # Entry point: Gateway login, command registration, worker starts
│   ├── config.ts             # Strongly-typed config loader
│   ├── state.ts              # Disk-backed state management interface
│   ├── client.ts             # Sonolus HTTP API client (fetching, submitting, gzip decompression)
│   ├── auth.ts               # Sonolus session token management and QR login flow
│   ├── levels.ts             # Level announcement and review forum polling loops
│   ├── replays.ts            # Replay monitoring and grade formatting loop
│   ├── commands.ts           # Slash command registration and interaction router
│   ├── fixTagsCommand.ts     # Tag standardization logic and /fixtags command
│   ├── fixBitrateCommand.ts  # Audio CBR re-encoding and reupload (/fixbitrate)
│   ├── changeHpCommand.ts    # Level life/HP parameter modifier and reupload (/change-hp)
│   ├── changeLevelCommand.ts # Chart difficulty rating updater (/change-level)
│   ├── changeChartCommand.ts # Chart LevelData replacement and reupload (/change-chart)
│   ├── postChartCommand.ts   # New chart create/upload using the live server form (/upload-chart)
│   ├── chartTags.ts          # Display-name to live backend tag mapping for upload and flavor toggles
│   ├── flavorTagCommand.ts   # Admin Vanilla/Chocolate chart tag toggles
│   ├── reviewCommand.ts      # Message context-menu Approve/Reject using live server actions
│   ├── submissionMatch.ts    # Maps a Discord message to a tracked chart or cosmetic submission
│   ├── bgmFile.ts            # Resolves BGM extension and Discord-safe Song - Artist filenames
│   ├── chartFile.ts          # Validates and prepares Sonolus LevelData attachments
│   ├── objectId.ts           # Shared parser for numeric IDs, item names, and Coconut/Sonolus links
│   ├── metadataCommand.ts    # Media probing and entity inspection (/metadata)
│   ├── downloadChartCommand.ts  # Public chart data and BGM download (/download-chart)
│   ├── replayCommand.ts      # Replay lookup by ID, user, or Discord ping (/replay)
│   ├── linkCommand.ts        # Manual Sonolus-to-Discord user account linking (/link)
│   ├── qrCommand.ts          # Manual Sonolus external session authentication (/qr)
│   ├── localize.ts           # Localization string mapper for Sonolus text keys (e.g. #FULL_VERSION)
│   └── utils.ts              # Channel loaders, score calculations, fuzzy Discord user matching
```

---

## 4. Subsystem Deep-Dive

### 4.1. Core Lifecycle & Workers (`src/index.ts`, `src/levels.ts`, `src/replays.ts`)

When the bot starts:
1. It registers all defined slash commands with the Discord REST API (`registerCommands`).
2. It sets up the `InteractionCreate` event listener (`setupInteractionHandler`).
3. It spawns **three parallel asynchronous long-polling loops**:
   - `updateLevels(client)`: Checks for published levels (`/levels/list`).
   - `updateReviewLevels(client)`: Checks for levels in the review queue (`/levels/list?type=filter&status=reviewing`).
   - `updateReplays(client)`: Checks for new replay recordings (`/replays/list`).

#### `updateLevels` Workflow:
1. Fetches current levels from `/sonolus/levels/list`.
2. Identifies new levels by checking against `state.hasLevel(level.name)` (`state/levels/`).
3. For each new level:
   - Registers level in local state (`state.addLevel(level.name)`).
   - **Auto-Fixes Tags**: Runs `fixLevelTags(level.name)` to normalize and sort tag order on the server.
   - Refetches fresh details (`fetchLevelDetails(level.name)`) to obtain updated tags and description.
   - Downloads and decompresses level data JSON to calculate `maxCombo` and `duration` (by traversing `#BPM_CHANGE` entities).
   - Prepares and optimizes the cover image.
   - Dispatches rich embed announcement to all configured `config.levelChannels`.

#### `updateReviewLevels` Workflow:
1. Fetches review levels from Sonolus API.
2. Synchronizes active review queue with `state/review_levels/`: archives threads for levels no longer in review.
3. For new or re-uploaded levels (hash change):
   - Resolves the author to a Discord user ID using `findDiscordUserBySonolusName` (or `state.getUserLink`).
   - Creates a new thread in each configured `config.reviewChannels` Discord forum.
   - Includes a short Aurora Eclipse editor link on the chart review post, built from the numeric id in names such as `coconut-aurora-eclipse-131`.
   - Saves thread IDs and data hashes to `state/review_levels/<levelName>`.

#### `updateReplays` Workflow:
1. Fetches recent replays from `/sonolus/replays/list`.
2. Filters for IDs greater than `state.replay` and verifies required tags (e.g., `heartHollow`).
3. Fetches the leaderboard record to determine player ranking.
4. Parses input judgments to calculate:
   - **Perfect+ Count**: Notes with judgment 1 and accuracy $\le 20\text{ms}$.
   - **Bad Count**: Entities recording `accuracyDiff`.
   - **Grade**: High-precision grading (`Z`, `SS+`, `SS`, `S+`, ..., `Fail`) and accuracy millisecond offset.
5. Sends rich embed to `config.replayChannels` and updates `state.replay`.

---

### 4.2. Sonolus API & Authentication (`src/client.ts`, `src/auth.ts`)

#### API Operations (`src/client.ts`)
- **`sonolusGet<T>(path, session?)`**: Executes GET requests with optional `Authorization: Bearer <apiKey>` and `Sonolus-Session: <session>`.
- **`fetchLevelData(level)` / `fetchReplayData(replay)`**: Downloads gzipped binary files and decompresses them using Node.js `gunzipSync` to extract raw Sonolus JSON data.
- **`submitLevel(name, values, session?)`**: Submits form URL-encoded data to `/sonolus/levels/<name>/submit` or custom action paths.
- **`uploadLevelFile(name, key, hash, buffer, session?)`**: Uploads modified binary files (audio or level data) to `/sonolus/levels/<name>/upload` with `Sonolus-Upload-Key`.

#### External Web Authentication (`src/auth.ts`)
When a command requires a Sonolus user session:
1. Checks for an active, unexpired session in `state.getSession(discordId)`.
2. If missing or expired:
   - Generates a UUID `key` and SHA-1 `hash`.
   - Generates a Sonolus external login deep link (`sonolus://external-login/.../<hash>`) and QR code image.
   - Displays direct link and QR code to the Discord user.
   - Polls `/sonolus/web/authenticate` every 2 seconds for up to 2 minutes until the user confirms on mobile.
   - Saves the resulting session token and expiration in `state/sessions.json`.

---

### 4.3. Tag Standardization Engine (`src/fixTagsCommand.ts`)

The tag standardization system cleans up and organizes chart tags:
1. **System Tag Stripping**: Ignores system metadata (`heartHollow`, `comment`, `##TIME_RELATIVE`).
2. **Tag Substitutions**: Maps aliases (e.g., `cutversion` $\rightarrow$ `#CUT_VERSION`, `tag_solo` $\rightarrow$ `Solo`) using defaults and `config.tagSubstitutions`.
3. **Group Sorting & Deduplication**: Sorts tags according to 11 priority groups (e.g., `Vanilla/Chocolate` $\rightarrow$ `Solo` $\rightarrow$ `Full Hands Required` $\rightarrow$ ... $\rightarrow$ `OP Frenzy`). If conflicting tags within a group are found, the higher-index tag is retained.
4. **Form Query Mapping**: Maps standard tag names back to server form option IDs (`tagIds` or `tags`) and submits the update.

---

### 4.4. Audio & Binary Transformation Tools

#### Audio Bitrate Fixer (`src/fixBitrateCommand.ts`)
- Downloads the level audio (`bgm.url`).
- Invokes FFmpeg via child process: `nice -n 19 ffmpeg -y -i <in> -threads 1 -b:a <192k|320k> <out>` (throttled to 1 thread and lowest CPU priority to prevent server starvation).
- Computes SHA-1 hash of converted MP3, submits metadata update, and uploads new audio payload.

#### HP/Life Modifier (`src/changeHpCommand.ts`)
- Downloads level data gzip block, decompresses to JSON.
- Modifies all entity data fields where `name === 'life'`.
- Re-compresses with `gzipSync`, computes SHA-1 hash, submits update, and re-uploads level data.

#### Difficulty Rating Updater (`src/changeLevelCommand.ts`)
- Treats "level" as the chart difficulty rating shown on `LevelItem.rating`.
- Authenticates like other admin mutation commands, reads the live edit (or other) action form, and submits the rating field using the query name advertised by the server.
- Accepts a numeric ID or Coconut/Sonolus chart link through the shared parser in `src/objectId.ts`.

#### Chart Data Replacer (`src/changeChartCommand.ts`)
- Takes a required Discord attachment and swaps it into the level's chart data.
- Accepts gzip-compressed Sonolus LevelData JSON, matching Coconut's client-side `levelData` file check. Uncompressed JSON, `.sus`, and `.usc` files are rejected.
- Resolves the level from `level-id` (numeric ID or Coconut/Sonolus link) or from the current review thread, matching `/change-hp`.
- Authenticates, reads the live edit form for the LevelData file field, submits that field's hash, and uploads through `/sonolus/levels/{name}/upload` when the server requests the file.

#### Chart Poster (`src/postChartCommand.ts`)
- `/upload-chart` is available to any Discord user and creates a new level as that user's signed-in Sonolus account. If they have no stored session, it starts the existing login flow.
- Required options: `title`, `artists`, `rating`, `cover`, `bgm`, `data`, and `description`. Optional: `preview`, `keywords`, tag options, `skin`, `background`, `sfx`, `particle`, and `private`.
- Boolean tag options: `alt-sounds`, `vertical-flicks`, `full-hands-required`, `meme`, and `enstars`. Category options allow at most one value: `speed` (`Speed Gimmick`, `Custom Speed`), `readability` (`Holdbreak`, `Anarchy`), `length` (`<1 Minute`, `>4 Minutes`), and `version` (`Full Version`, `Cut Version`, `Extended Version`).
- Each selected display name is matched to the live create-form tag title. Full Version, Cut Version, and Extended Version use the backend titles `#FULL_VERSION`, `#CUT_VERSION`, and `#EXTENDED_VERSION`. The command then submits the create form's tag option `name` values.
- Cover, BGM, and chart data are required even if the live create form marks those files optional, because a playable chart needs them. Preview stays optional unless the live form marks it required.
- Optional cosmetics accept a raw ID or a Coconut/Sonolus link parsed by `src/objectId.ts`. A numeric ID is resolved to the live item name, then submitted as the app's camelCase SIL JSON on the create form's `serverItem` query. `private` is submitted as `1` or `0` on the form's toggle query. If a linked object cannot be resolved, the bot replies privately and does not create the chart. If `private` is omitted, the field is left unset so the server default applies.
- Authenticates, reads `GET /sonolus/levels/info` for the signed-in create form, submits `POST /sonolus/levels/create`, then uploads requested files through `POST /sonolus/levels/upload`.
- Reuses `src/chartFile.ts` for LevelData validation.

#### Vanilla and Chocolate tag toggles (`src/flavorTagCommand.ts`)
- Administrators can right-click a chart message and use **Vanilla** or **Chocolate**. Replies are private to the invoker.
- The command uses `src/submissionMatch.ts`, including the rule that a kind-qualified URL identifies one submission. It then toggles the chosen tag on that chart. If the other flavor tag is present, it is removed so Vanilla and Chocolate stay mutually exclusive.
- Current chart tags are remapped to the live edit-form tag option `name` values before submit. Internal status tags such as `#REVIEWING` and `#DRAFT` are skipped, so Vanilla and Chocolate still work while a chart is in review or still a draft. The chart's other user tags are kept.

#### Media Metadata Probe (`src/metadataCommand.ts`)
- Downloads media resources (Cover, BGM, Preview, Data) into `./tmp/`.
- Executes `ffprobe` to inspect stream codec, channels, duration, and bitrates.
- Detects format issues (e.g., OGG containers, Variable Bitrate audio warnings) and extracts BPM changes and offsets from level data.

#### Chart Download (`src/downloadChartCommand.ts`)
- `/download-chart` is available to any Discord user. Required option: `id` (numeric chart ID or Coconut/Sonolus chart link, parsed by `src/objectId.ts`).
- Resolves the level from the live server, then downloads the chart data and BGM.
- Replies with two attachments: gzip chart data named `Song - Artist.gz`, and the BGM named `Song - Artist` with the extension detected the same way as `/metadata` (`src/bgmFile.ts`).

---

## 5. State Persistence Architecture (`src/state.ts`)

All persistent state is stored locally under the `./state/` directory in simple, crash-resilient file formats:

| File / Path | Format | Description |
|---|---|---|
| `state/levels/<name>` | Empty file | Presence of file indicates level has been announced. |
| `state/review_levels/<name>` | JSON | `{ hash: string, threads: { [channelId]: threadId }, active: boolean }` tracks active review forum threads. |
| `state/replay.json` | JSON integer | Highest replay ID processed. |
| `state/users.json` | JSON Object | Dictionary of `SonolusUsername: DiscordUserId` manual links. |
| `state/sessions.json` | JSON Object | Dictionary of `DiscordUserId: { sonolusName, session, expiration }` cached auth sessions. |

---

## 6. Troubleshooting & Maintenance Guide

### 6.1. Common Issues & Solutions

| Symptom | Probable Cause | Where to Look | Fix / Solution |
|---|---|---|---|
| Level announcements not posting | Bot cannot read level channels or Sonolus API unreachable | `src/levels.ts` (`updateLevels`), `src/client.ts` | Verify channel IDs in `config.json`, check Discord bot channel permissions, check bot console logs for connection timeouts. |
| Review threads not created or not archived | Channel is not a Guild Forum channel or lacks thread permissions | `src/levels.ts` (`updateReviewLevels`), `src/utils.ts` (`getForumChannels`) | Ensure `config.reviewChannels` are forum channels and bot has `CreateForumThreads` / `SendMessagesInThreads` permissions. |
| `/fixbitrate` fails or hangs | `ffmpeg` is not installed or path is invalid | `src/fixBitrateCommand.ts`, `src/utils.ts` (`execute`) | Ensure `ffmpeg` and `ffprobe` are installed on the host system (`sudo apt install ffmpeg`). |
| Admin commands reject edits (401/403) | Sonolus session expired or account lacks admin rights | `src/auth.ts`, `src/state.ts` (`sessions.json`) | Use `/qr` to re-authenticate with an admin account, or configure `apiKey` in `config.json`. |
| Audio VBR warnings on `/metadata` | Audio was encoded with variable bitrate | `src/metadataCommand.ts`, `src/fixBitrateCommand.ts` | Run `/fixbitrate id:<id>` to convert to 192k CBR. |

---

## 7. Extending the Bot

### Adding a New Slash Command:
1. Create `src/yourCommand.ts` with a `data = new SlashCommandBuilder()` and an `async execute(interaction)` function.
2. Export the command object.
3. In `src/commands.ts`:
   - Import `yourCommand` and add `yourCommand.data` to the `commands` array.
   - Add a routing branch in `setupInteractionHandler` (`else if (interaction.commandName === '...')`).
4. Rebuild the TypeScript project: `npm run build`.
5. Restart the bot (`npm start` or `./run.sh`).
