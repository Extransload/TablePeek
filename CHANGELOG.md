# Changelog

All notable changes to TablePeek are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html): while TablePeek is at 0.x, new features raise the minor version and fixes raise the patch version.

## [Unreleased]

## [0.24.0] - 2026-12-22

TablePeek made for a phone: thumbs, the on-screen keyboard and gestures. And a query's result sorts by a click on a column's name, on every screen.

### Added

- **A row as a card.** On a phone, tapping a row opens all of its fields one under another, long values whole. Slide sideways for the next row; copy a value or edit it there, a field at a time. A phone shows the SQL of an edit and asks before running it, whatever the safe mode.
- **Hold and pull.** Holding a cell offers its value to copy or filter by, and pulling a table down reads it again.
- **A table as large as you like.** On a phone, two fingers on the rows make the table larger or smaller, from half to three times its usual size, and it stays that size; Table size in the ⋯ menu does the same with one thumb.
- **A phone on its side.** Held sideways, a phone keeps its own layout, with its bars on one line and the tabs at the right to leave the rows more height. In the Android app a button in the top bar turns the page, even with rotation locked.
- **SQL keys over the keyboard.** While you type in the editor on a phone, a row above the keyboard has the marks its letters hide, common SQL words, and your tables and columns, with Run always at its end.
- **More room for rows.** Scrolling down a result on a phone folds away the bars around it, and a little scroll back up brings them back; the arrows in the top bar put them away until you want them again.
- **Sort a query's result.** Clicking a column's name in a query's result sorts its rows, as in a table: once up, again down, again back to the query's own order, and ⇧-click adds a column. The rows already fetched are sorted without running the query again; of a result cut at the row limit, only those, and TablePeek says so. On a phone a tap on the name sorts, and holding it picks the column up to drag it elsewhere, in a table as well.
- **Share an export from the Android app.** A finished export can be handed to another app; before, it stayed in a folder no other app could open.

### Changed

- **A phone's bars hold what a phone needs.** The top bar has the connection (tap it to switch, open or close one), the safe mode and a menu with the rest; menus come up from the bottom edge. Rows are taller, the first column stays put as you scroll sideways, and the next page is in reach. The console moved into a query's messages. ER diagrams, pivots, index editing, importing and backups are left to wider windows.
- **Connecting on a phone.** Tapping a kind of database goes straight to its form, which starts with what the connection needs and folds the rest away.

### Fixed

- **Edits in a result with moved columns.** After a column was dragged elsewhere in a result, an edit saved to the right column but could show in the wrong one once the rows were read again.
- **The Android app's keyboard and back button.** The keyboard no longer covers the editor or a form's buttons, and Back closes an open menu, card or dialog before it leaves the page.

## [0.23.0] - 2026-12-21

TablePeek on a phone, one pane at a time.

### Changed

- **A phone gets one pane at a time.** On a screen 640px wide or less, tabs at the bottom switch between the list, the editor, the results and the console, each across the whole width. Running a query or opening a table shows its rows, a tap on a history entry opens it, and the editor bar's Run button fits on screen. Wider screens, a tablet or Samsung DeX included, keep the side-by-side layout.

### Fixed

- **Settings on a phone.** The settings sheet covers a narrow screen instead of squeezing the app beside it, and dialogs and the settings sheet keep clear of the Android app's status and navigation bars.

## [0.22.0] - 2026-12-21

TablePeek on Android, as an experimental app.

### Added

- **An experimental Android app.** Each release now has `TablePeek-…-aarch64-linux-android.apk` for 64-bit ARM devices on Android 7.0 or later: the same TablePeek, running its server inside the app, best on a tablet or Samsung DeX. It asks for passwords each time instead of saving them, connects over TLS with the device's own certificates, and its update notice links the new APK.

## [0.21.0] - 2026-12-11

Write SQL with AI looks at your tables, and with your leave their values, before it answers, and checks its SQL on the database.

### Added

- **Let the AI look at values.** A new switch in Settings › AI, off by default, lets the model run read-only queries of 20 rows at most before it writes, to see how a status is stored or what a JSON column holds. Their results go to the AI provider; with the switch off, no row data does. On a ten-table test shop, eight Korean requests that hinge on stored values (`kakaopay`, `captured`, a JSON flag) came back right 16 times out of 16 with it on, against 4 of 8 before; answers through the Codex CLI take about 18 s instead of 8.
- **The Codex CLI gets the same lookups**, over MCP at TablePeek's own address for the one run.

### Changed

- **Write SQL with AI looks at the database before it answers.** The model no longer writes from the table list alone: it reads the tables it will use and those linking them (columns, keys, enum values, indexes, foreign keys both ways, row counts), checks its SQL with `EXPLAIN` (never `EXPLAIN ANALYZE`) and fixes what the database reports. The box shows each lookup as it happens, and the finished answer says whether the database took it. Statements it runs show in the console log, stop when you run your own, and never run inside a transaction you opened.

## [0.20.0] - 2026-12-10

Write SQL with Claude through an Anthropic API key.

### Added

- **Claude through an Anthropic API key.** Settings › AI › Claude · Anthropic takes an API key (kept in the OS keychain, never shown again; **Get an API key** opens the Claude Console). Its models are listed from your account, and any of them can write SQL or, a fast one such as Claude Haiku, suggest as you type. Requests go from the TablePeek server straight to Anthropic and are billed to your API account.

## [0.19.6] - 2026-12-02

PostgreSQL and SQL Server backups restore into a new database with their numbering, and a restore can no longer hang on its own INSERTs.

### Fixed

- **PostgreSQL and SQL Server backups restore into a new database, numbering as before.** A backup's `CREATE TABLE` left out what numbers new rows: a PostgreSQL `serial` column was written with a default from a sequence the new database doesn't have (the restore failed at that table, even into the same database once the table was dropped), and identity columns (`GENERATED … AS IDENTITY`, SQL Server's `IDENTITY`) came back as plain columns. They are now written as `serial`, `GENERATED … AS IDENTITY` and `IDENTITY(seed,increment)`; the rows go in with their own ids (`SET IDENTITY_INSERT` on SQL Server, `GENERATED ALWAYS` lifted while they load on PostgreSQL) and the numbering then goes on after the largest. SQL Server's `CREATE TABLE` no longer names the database it was read from, so it restores into the database it runs on. Checked with TablePeek's restore and with `psql` and `sqlcmd`.
- **SQL Server keeps a `SET` for the session.** Statements were sent as `sp_executesql` calls, which take back a `SET` (`IDENTITY_INSERT`, `NOCOUNT`, an isolation level) when they end; they now go as a batch, as SSMS and `sqlcmd` send them.
- **A restore whose `INSERT`s wait on each other no longer hangs.** Two `INSERT`s running side by side with the same key (a broken file) could wait on one another for good on PostgreSQL. An `INSERT` that waits more than five seconds for a lock now runs again, with everything after it, one at a time, so the restore ends as running the file in order would. SQL Server restores run one statement at a time, as its `INSERT`s into one table wait on each other there.
- **A restore that fails before its file is fully sent says where it stopped.** The browser saw the answer as a broken upload and the window showed nothing; the server now reads the rest of the file first.

## [0.19.5] - 2026-12-02

A failed or stopped restore leaves exactly the file up to where it stopped, and MySQL dumps write line breaks in text as escapes so any client restores them exactly.

### Fixed

- **A failed or stopped restore leaves exactly the file up to where it stopped.** The `INSERT`s a restore runs side by side each run in a transaction of their own, committed in file order once every statement before them is; a failure or a stop commits nothing after it and rolls back the rest, as running the statements one after another (or the `mysql` command) would. Before, up to three `INSERT`s after a failed one could stay.
- **MySQL dumps keep line breaks in text exactly, whatever restores them.** A value with a Windows line break (`\r\n`, as in a stored nginx error page) was written into the `INSERT` as is, and the `mysql` command drops a `\r` before a line's end, so it restored three rows of a production dump one character per line shorter. Line breaks, NUL and Ctrl-Z in text are now written as `\n`, `\r`, `\0` and `\Z`, as mysqldump writes them. TablePeek's own restore kept them before too.

## [0.19.4] - 2026-12-02

An export or a backup stops whole instead of leaving out a table it can't read, and a failed or stopped restore cancels the rows still going in.

### Fixed

- **An export or a backup no longer leaves a table out.** A table whose structure couldn't be read (dropped after the window opened, or not readable with the connection's rights) was skipped with a comment in the file, so the dump looked whole and restored without it. Now the export or backup stops before writing anything and names the table.
- **A restore that fails or is stopped ends at once.** The `INSERT`s running beside a failed one that come after it in the file are cancelled, and a stop cancels every one running, instead of letting them finish; a cancelled statement leaves none of its rows.

## [0.19.3] - 2026-12-02

Restores put a dump's rows in over several connections at once, about 1.6 times as fast.

### Changed

- **Restoring a dump is about 1.6 times as fast.** A restore ran every statement one after another on one connection, so the database wrote rows on one thread. Now its `INSERT INTO` statements go in over four more connections at once (MySQL, MariaDB, PostgreSQL, SQL Server), and everything else still runs in file order after the rows before it. A 700 MB MySQL dump restores in 15 seconds instead of 25. Files that need one session (a transaction, `LOCK TABLES`, mysqldump's `/*!…*/` lines) run as before.

## [0.19.2] - 2026-12-01

Exports and backups read table structures side by side, about five times faster over a slow link.

### Changed

- **Exports and backups read table structures about five times faster.** Before writing, an export reads every table's columns and `CREATE TABLE`, a handful of queries a table. They were read one table at a time on the page's connection, so over a slow link (a cloud SQL proxy, an SSH tunnel) a hundred tables took tens of seconds; now the server reads them on up to six connections at once (the extra ones close when done). Measured with 30 ms between TablePeek and MySQL: 103 tables in 4.5 s instead of 25 s.

## [0.19.1] - 2026-12-01

An export shows in the corner the moment you press Export, while its tables' structures are read.

### Fixed

- **An export shows from the moment you press Export.** Before the server started writing, the window read every table's structure (columns, `CREATE TABLE`) one by one, and for a database of a hundred tables it sat for many seconds with only Stop and "Continue in background" and the statements scrolling by in the console. The window now closes at once and the card at the bottom right shows "Reading structures 23/103 · users" with a bar, then the rows as they are written; Stop works during that step too. The same goes for SQL backups, and MongoDB, Elasticsearch and OpenSearch exports.

## [0.19.0] - 2026-12-01

Export progress you can watch live, exports of large rows that stay light, and MySQL backups that restore.

### Added

- **Live export progress in the corner.** Pressing Export (or Save backup) puts a card at the bottom right at once, updated twice a second: the file, the table being written ("Item 3/42 · users"), rows, size on disk, speed, roughly how long is left, and the time so far. While the database is still preparing its first rows it says so, with the seconds counting, so a slow start no longer looks frozen. Stop is on the card (it asks first, since the file is thrown away), the card folds to one line, and when the export ends it shows the size and duration with **Show in Finder**. Several exports stack; the job queue shows the same details.
- **A system notification when an export ends** while TablePeek isn't in front (macOS and Linux).

### Fixed

- **SQL backups of MySQL and MariaDB restore again.** The backup's `CREATE TABLE` was rebuilt from the column list: it named the source database (`` `manuscript_converter`.`users` ``), so a restore elsewhere created the table in the wrong database or failed, and expression defaults came out unusable (`DEFAULT _utf8mb4\'[]\'`, "SQL syntax error"), with `AUTO_INCREMENT`, `ON UPDATE`, generated columns and the character set left out. It is now the server's own `SHOW CREATE TABLE`, which holds the indexes and foreign keys too; the Structure tab's DDL and "Copy CREATE statement" show it as well. Backups made with 0.18.0 or earlier should be made again.
- **Backups of tables with large values restore.** Up to 1,000 rows went into one `INSERT`, so rows of large text made statements of hundreds of megabytes, which MySQL refuses ("Got a packet bigger than 'max_allowed_packet' bytes"). A statement now ends once it passes 1 MB, as mysqldump does.
- **Exports of tables with large rows keep memory low and keep moving.** Rows were read 5,000 at a time whatever their size, so a table of large documents held about a gigabyte per batch (the app passed 2 GB) and the file and the progress stood still for tens of seconds between batches. Reads now also end a batch at about 8 MB, on every engine (MongoDB, Elasticsearch and OpenSearch exports too).

## [0.18.0] - 2026-12-01

Exports of any size, written straight to disk where you choose, with progress and Stop in the job queue.

### Added

- **Choose where an export is saved.** Every export window (tables and query results, SQL backups, MongoDB, Elasticsearch and OpenSearch) shows the whole path the file goes to, lets you edit its name there, and **Change…** opens the system's save dialog. It starts in the Downloads folder, then in the last folder used. A file already there is replaced only after you agree. Saving a Redis key, a GridFS file, a binary cell, a collection's schema, exported connections or a saved query opens the save dialog too, instead of dropping the file in Downloads.
- **Exports run in the job queue and can be stopped.** The queue shows what is being written, how many rows (documents, hits), how many bytes and how fast; it keeps going after its window closes, and Stop ends the read on the database. A finished export shows its path with **Show in Finder** (**Show in folder** elsewhere), and the queue's button stays in the tab bar until finished jobs are cleared.
- **Gzip for CSV and JSON exports**, as SQL exports already had.

### Changed

- **Exports of any size.** The TablePeek server now reads an export's rows (documents, hits) once, straight from the database, and writes them to disk as they arrive, instead of the page gathering the whole file in memory and handing it to a download. A table of many gigabytes exports with flat memory and at the database's speed (12 million MySQL rows, 3.3 GB of CSV, in about 15 seconds on a laptop), with no row limit (a query result, a view or a table without a key was cut off at 500,000 rows) and no time limit (a large export failed with "데이터 응답 시간이 초과되었습니다").
- **The page keeps working during a table export.** Tables and data tabs are read on a connection of the export's own, so queries and edits on the same connection no longer wait for the export. A query re-run for all its rows still uses the page's connection, which it may depend on.
- **No partial files.** An export is written as `name.part` and takes its name only once all of it is on disk; a failure or Stop removes it.
- **Several Excel items go into one workbook**, a sheet each, instead of a zip of workbooks.

## [0.17.0] - 2026-11-26

Selected text is easy to see again in every editor, and its colour can be picked.

### Added

- **Pick the colour of selected text.** Settings › Appearance › Syntax colors › **Selection** sets the background of selected text for the theme shown, in the SQL editor, the MongoDB, Elasticsearch and Redis editors, and anywhere else on the page. An editor that isn't focused shows its selection paler.

### Fixed

- **Selected text in the editors is easy to see.** Text selected in the SQL editor (and the MongoDB, Elasticsearch and Redis editors) was drawn in CodeMirror's own near-background grey-green (#223333) on dark themes and pale lilac on light ones, in place of the app's colour, so a selection was hard to make out. It is now the theme's accent laid over its background, the same colour text selected elsewhere in the app takes.

## [0.16.0] - 2026-11-20

Peek sums up a short query result above its rows, and every date and number is written in the interface language.

### Added

- **Peek sums up a query result by its shape.** Above the rows of a query tab, a result of 50 rows or fewer gets a line of what it says and a small picture of it: one row of numbers shows them large (6,000, 11,217,990); a label column with number columns gives the biggest share and the highest values ("Largest share of orders: delivered · 40% (2,400 of 6,000)") with a share bar; a date, month or year column with number columns names the value that stands out from the rest ("2025-01 stands out: orders 920, 2× the median 460") over a small line, with buttons to pick the column drawn. The number cells get a bar for their size in the column, and a value that stands out is drawn in yellow. Every query result also shows decimals without their binary rounding tail (271.41, not 271.40999999999997); copying, exporting and editing still use the value as stored. The summary is worked out by fixed rules in the app (no AI, and no data leaves it), in the interface language, with numbers written the way that language writes them. Peek is on by default; the **Peek** switch at the right of the result bar, or Settings › Data Table › Query › Peek, turns it off.

### Fixed

- **Dates and numbers follow the interface language.** With English chosen on a Korean system, Settings showed "Last checked: 2026. 11. 20. 오후 2:06:07", and the activity log, Elasticsearch API keys and index dates, MongoDB GridFS uploads and saved pipelines, Redis slow log entries and the performance charts' times were written the browser's way too (the activity log always in Korean). Every date and number on screen is now written in the interface language's format ("11/20/2026, 2:06:07 PM" in English, "2026. 11. 20. 오후 2:06:07" in Korean), whatever the system's language; the query history's day headings also change with the language at once.

## [0.15.0] - 2026-11-18

Connections that drop come back by themselves, a red connection tab the moment one is gone, and Stop that always stops.

### Added

- **The connection tab shows at once when a connection is gone.** While TablePeek checks a connection that sat idle, the tab of that connection in the top bar fills up in the connection's colour, as it does on first connecting; a check that answers at once shows nothing. As soon as the connection is found gone (the check gets no answer within 2 seconds, the server closed it, or an action failed because it did), the fill races to full and the tab turns red, its tooltip saying "Connection lost", and stays red until the connection answers again, while TablePeek connects again behind it. Connecting again gives up after 6 seconds, so a server that accepts connections but never answers no longer holds actions; the actions waiting behind that attempt fail with the same message instead of each waiting again. Stop ends the wait at once, and the next action tries again.

### Fixed

- **The completion list is no longer cut off at the bottom of the editor.** Typing on one of the editor's last lines opened the suggestions under the bar below the editor, so only their top edge showed (most often in the desktop app). The completion list, its info panel and the editors' other popups now float above everything, as the app's other menus do.
- **Stop ends a statement on a server that stopped answering.** A query sent to a server that had frozen or dropped off the network kept loading after Stop, along with everything waiting behind it (the schema, the table's details), because the server never acted on the cancel. Now a statement still running two seconds after Stop ends anyway and the next action connects again; on PostgreSQL and CockroachDB the connection is dropped at once, so what was waiting behind the statement ends too. A transaction that was open on it is reported as rolled back. A server that answers the cancel is unaffected.
- **The app opens while a connected server doesn't answer.** Reloading the page (or opening a new window) while one open connection's server had frozen left the whole app on "Loading…", because listing the open connections waited on that server's tables. The list now waits at most two seconds, then shows that connection as it was last known, so the app opens and the other connections work.
- **A connection that dropped comes back by itself.** When the server or the network ended a connection (an idle timeout, a restart, a sleeping laptop, a tunnel that went down), every action failed until the connection was closed and opened again. Now, before running anything on a connection that sat idle for 30 seconds or whose last action failed, TablePeek checks it with a ping and connects again the same way, through a newly opened SSH or HTTP tunnel if it used one, to the database it was switched to. What you ran is never sent twice: the check comes first, so an action that was already under way when the connection dropped still fails once and the next one works. A transaction that was open on the lost connection is reported as rolled back. PostgreSQL, CockroachDB, MySQL and MariaDB, SQL Server, Oracle, Redis and Valkey reconnect this way; MongoDB, Elasticsearch, OpenSearch, Cassandra, ScyllaDB and ClickHouse already recovered on their own.

## [0.14.1] - 2026-11-17

⌘W closes a connection once its tabs are gone.

### Fixed

- **⌘W closes the connection once its tabs are gone.** In 0.14.0 a connection whose last tab had been closed stayed open however often ⌘W was pressed. Now the next ⌘W closes it and the next open connection, or Home, comes forward. In a Redis or Valkey connection, which has no tab strip, ⌘W closes the connection at once; the demo or `--db` connection, which can't be closed, is left for Home.

## [0.14.0] - 2026-11-17

An intro as TablePeek starts, ⌘I that toggles Beautify, and ⌘W that closes one level at a time.

### Added

- **An intro as TablePeek starts.** Each launch of the desktop app, and the first browser tab after `tablepeek serve` starts, opens with the TablePeek mark, its name and tagline over your background picture for about five seconds before Home shows. Any key or click skips it; a reload, another tab or a new window doesn't play it again. Turn it off in Settings › Appearance › Show intro on launch; with Reduce motion on it never plays.

### Changed

- **⌘I turns Beautify on and off.** Pressed again on the SQL it just laid out, Beautify puts back the text you had; on SQL that is already laid out (opened that way, or typed so), it folds it onto one line, and the next press lays it out again. Before, a second press did nothing.
- **⌘W closes one level at a time in the desktop app.** It closes the tab in front; in a connection with no tab left it closes the connection (the next open one comes forward, or Home); at Home it closes the window, and with the last window TablePeek quits, so ⌘Q stays the one key that quits at once. In a browser tab ⌘W still closes tabs and then the connection; Home leaves the browser tab to the browser.

## [0.13.0] - 2026-11-16

Every number in Settings steps with ▲ ▼ and takes typing.

### Changed

- **Every number in Settings steps and takes typing.** Font sizes, the maximum rows, the query time limit and the activity-log days are a field with ▲ and ▼ beside it, in place of a list or a bare number box: type a number (Enter or leaving the field sets it, kept in range; Esc puts it back), press ↑ or ↓ in the field, or click ▲ ▼, holding them to keep going (Shift steps ten at a time). A font size that follows another shows that size marked as following; emptying its field makes it follow again. The sliders' fields and − + work the same way.

## [0.12.0] - 2026-11-16

⌘+, ⌘− and ⌘0 size the area you are in.

### Changed

- **⌘+, ⌘− and ⌘0 size the area you are in.** With the focus in the SQL editor (or another code editor, or the console) they size the editor's font; in the data table, the table's; anywhere else, the interface's. The other areas keep the size they show, and the notice says which one changed. ⌘0 puts that area back to 12px.

## [0.11.0] - 2026-11-16

Shortcuts of their own in the desktop app and in a browser tab.

### Changed

- **Shortcuts of their own in the app and in a browser.** Settings › Shortcuts now keeps one set for the desktop app and one for TablePeek in a browser tab, so changing one leaves the other alone; the app starts from the shortcuts both shared. In the app, ⌘T, ⌘W and ⇧⌘[ / ⇧⌘] open, close and switch tabs as in other Mac apps, without the ⌥ keys a browser needs, and only the app menu's keys (⌘Q, ⌘H, ⇧⌘W) are marked as taken.

## [0.10.1] - 2026-11-16

Connections that were open come back open after an update or a restart.

### Fixed

- After an update, or quitting and opening the app again, the connections that were open come back open, with their tabs where they were, instead of the app starting at Home with them gone. Those that need a password typed in stay closed, and a notice says how many.

## [0.10.0] - 2026-11-16

Text size from the keyboard: ⌘+, ⌘− and ⌘0.

### Added

- **Text size from the keyboard.** ⌘+ (or ⌘=) and ⌘− make every font in the app one pixel larger or smaller together, and ⌘0 puts them back to the defaults, wherever focus is; a notice shows the size. They are the same sizes as Settings › Appearance › Font, and can be rebound in Settings › Shortcuts.

## [0.9.0] - 2026-11-13

Redis and Valkey, with a workbench of their own; every area's background in Settings; every list and tree opening and closing with motion.

### Added

- **Redis and Valkey.** Connect to a Redis 6–8 or Valkey server with a `redis://` or `rediss://` string or the host fields, a password or an ACL user, TLS with a CA and client certificates, and SSH or HTTP tunnels. Redis opens in a workbench of its own, laid out like RedisInsight's Browser: a strip on top picks the database (with each one's key count) and shows keys, memory, operations per second, clients and the version; the Browser lists keys as you scan (never `KEYS`), by pattern and type, as a list with each key's TTL and size or as a tree by `:`, and shows the selected key beside it: strings and RedisJSON documents with every one of RedisInsight's formatters, Auto picking one from the bytes: Unicode in a code view with line numbers and JSON or XML colours, redis-cli's `\xNN` ASCII, Binary, HEX as offset | bytes | ASCII, JSON in Quick Look's explorer (search, expand and collapse, copy path or value), Markdown drawn safely (no HTML or scripts), Msgpack, Base64 decoded and read again, **Pickle** (Python protocols 0–5, read by a small interpreter that never imports or calls anything, so Django cache and session keys open as a tree, with datetime, Decimal, UUID, sets and bytes written readably and class instances described), Protobuf without a schema, PHP and Java serialized data, 32- and 64-bit float vectors and Unix timestamps in local time and UTC; JSON, pickles, PHP and Msgpack inside a decoded value are decoded too (**Decode inner values**), all in one compact toolbar under a one-line key header (type, name, TTL, size, length and encoding as chips), with the tree's search, Tree/Raw and expand controls in it, the picked node's path above its value, and the less used buttons in a ⋯ menu when the pane is narrow; hashes, lists, sets, sorted sets and streams a page at a time, their values coloured by kind as the data table colours them (numbers, booleans, null-ish words, JSON token by token), long ones cut with **More**, and any one opened (its ⤢, the row's button or Space) in the same viewer over the table. Edit a string, a document or a long value in a code editor (JSON checked as you type with the error underlined, **Format** and **Minify**, Msgpack as JSON, ⌘S to save; bytes that aren't UTF-8 as hex or `\xNN`; the decoded formats are read-only), short rows in place, add several at once, create keys of every type, rename them inline, set or remove their TTL, delete them, and export a key's value to JSON or text. The CLI runs commands as redis-cli does and shows each reply's type, with safe mode asking before `FLUSHALL`, `CONFIG SET` and the like; Slow log and Server (every `INFO` section, clients to disconnect) complete it. Redis Cluster and Sentinel are not supported yet ([details](docs/engines/redis.md)).
- **Every area's background in Settings.** Over a background picture or in a see-through window, Settings › Appearance › Opacity now has **Main area** (the editors, tables, results, plans, ER diagram, structure and server pages, every MongoDB, Elasticsearch and Redis tab, and Home; 0% by default) and **Cards** (the cards, panels and code blocks inside any area, the settings sheet's included; 88% by default, as the settings cards were) beside the top bars, sidebars, console, toolbars and settings sheet, so no part of the app has a background Settings can't set.
- **Sliders you can step and type into.** Every slider in Settings has **−** and **+** beside it (one step, ten with Shift; held down, they keep stepping, faster the longer they are held) and its value in a field: type a number and press Enter or leave the field to set it, kept within the slider's range; Esc puts the value back.

### Changed

- **Redis CLI like a terminal.** The CLI runs down from the top, its prompt right under the last reply, as in Tern; Stop and Clear float in the corner. Settings › Appearance › **CLI input** › Docked puts the input back in a bar at the bottom.
- **Everything that opens and closes moves.** Tables in the sidebar unrolling their columns, sidebar sections, history days and query folders, MongoDB databases and buckets and Elasticsearch sections, nested fields in MongoDB documents, schemas and Elasticsearch mappings, the folders of the Redis key tree, the nodes of every JSON tree (Quick Look, its large view, the document views), the connection dialog's SSH, HTTP proxy and advanced sections, the filter bar, the structure page's properties, triggers and CREATE panes, raw plans and an error's **Details**: what opens grows into place as the rows below make room, its rows dropping in one after another, and what closes folds away as they slide back up, while every chevron turns along. A folder with thousands of keys opens as smoothly as one with three, as only what's on screen moves; keyboard, selection and scrolling are untouched, and with Settings › Appearance › Reduce motion on everything jumps straight to the end.

### Fixed

- Dropdowns: their text no longer touches the field's left edge, the list's options start where the field's text does, with the check mark of the picked one at the end of its row, and "1 keys", "1 members" and the like read in the singular.
- The Home screen's moving floor no longer throws an error when its window has no room (hidden, or squeezed to nothing) and comes back when it has room again.
- Over a background picture or in a see-through window, the Chart, Pivot, Message and plan views no longer lay a darker layer of their own: they run on from the editor and the grid like the Data view, and the Chart and Pivot bar follows **Opacity › Toolbars**.
- Over a background picture or in a see-through window, no view lays a darker layer of the page's colour of its own any more: the MongoDB and Elasticsearch panes and editors, the structure and DDL panes, the ER diagram, Home, the sidebar's connection strip, the data table's header, row numbers and alternate rows, and fields all run on from their area, and sticky table headers take their area's colour, blurring the rows beneath. The server and update banners follow **Opacity › Notices**, and the lock screen hides the app and lies on the picture or the desktop.
- Oracle EXPLAIN plans read a cost like `1219K` as 1,219,000, not 1219.
- Safe mode asks before running PostgreSQL's `EXPLAIN (ANALYZE, …)` on an INSERT, UPDATE or DELETE, which runs the change.
- Elapsed times near a unit boundary read "1m" and "1.0s" instead of "60.0s" and "1000ms".
- Renaming a SQL Server table or column whose name has a quote or bracket in it works instead of failing.

## [0.8.0] - 2026-11-11

Background pictures you add are kept, as many as you like, to pick from or remove.

### Added

- **As many background pictures as you like.** Settings › Appearance › Background picture keeps every picture you add (with **+**, several at once if you like) in a row of its own beside the built-in photograph, to pick from at any time; **×** on one removes it. The picture you had before becomes the first of them.

## [0.7.3] - 2026-11-11

Appearance settings that each do what they say: one background opacity, floating surfaces at the opacity picked, and Settings sliding in with the app.

### Changed

- **Settings › Appearance, sorted out.** One **Background** opacity, under the new **Opacity** group with every other opacity, sets how opaque the app is over what is behind it, the picture or the desktop, in place of the material's Opacity and Opacity over the picture, which each went unheeded while the other applied; the one in use carries over. The material's **Blur** shows only where it does something: in the desktop app, under Clear, with no picture. A background picture keeps the desktop app's window solid, as it covers it anyway.
- **Floating surfaces as picked.** Quick Look, dialogs, menus, the command palette, tooltips and notices always blur what is under them, the same however the material is set, and take their opacity as set, down to 0%, instead of never going under 60% (or turning opaque under Clear with a light blur). They start at 50%.

### Fixed

- Opening and closing Settings, the app gives up its room and takes it back as the sheet slides, instead of jumping to its new width.

## [0.7.2] - 2026-11-11

Parts of the window set apart over a picture, the settings sheet part of the page, and panels that move with what is beside them.

### Fixed

- Over a background picture or in a see-through window, the sidebars, the editor, the table, the console and the settings sheet are set apart again: the lines between them are hairlines of the text colour, as Tern's are, where the theme's line colour sank into the picture.
- The sidebar, the row detail column and the console no longer slide in and out on their own while the editor and the table beside them jump to their new size: what is beside them now gives way and takes the room back as they move.
- Over a background picture or in a see-through window, the settings sheet no longer stands apart as a blurred pane of its own: docked beside the app, it runs on from it over the same picture, as Tern's settings do, with nearly solid cards so its words read. **Opacity by area › Settings sheet** (0% by default) lays its own colour over it, in place of its floating opacity.
- In Settings, a changed setting's dot and Reset follow its name when the name wraps, instead of standing apart at the line's end; the background picture's tiles centre what they hold, and the way to pick your own is a plus.

## [0.7.1] - 2026-11-11

A photograph as the built-in background picture.

### Changed

- **Built-in background picture.** Settings › Appearance › Background picture now offers a photograph, snowy peaks under a starry pink sky (from Unsplash), beside None and a picture of your own, in place of 0.7.0's drawn table floor; a window that had the drawn one shows the photograph.

## [0.7.0] - 2026-11-11

A built-in background picture in the theme's colours, and an opacity of their own for every part of the window over it.

### Added

- **Built-in background picture.** Settings › Appearance › Background picture › **Built-in** draws the home screen's table floor under a night sky (a daytime one on a light theme) in the theme's own colours, and follows the theme.
- **Opacity by area.** Over a background picture or in a see-through window, the top bars, the left sidebar, the right sidebar, the console below and the results' toolbars each lay as much of their own colour over the page as you set, and the floating surfaces, the settings sheet and notices each have their own opacity. The floating surfaces turn to glass over a background picture whatever the material.

### Changed

- Over a background picture or in a see-through window, the sidebars, the console, the top bars and the toolbars no longer lay a layer of their own over the page by default, so they run on from the editor and the table with no edge between them, as Tern's panes do; **Opacity by area** brings an edge back.

## [0.6.0] - 2026-11-11

A picture behind the app, an editor and grid that no longer darken over it or in a see-through window, and Apple silicon only on macOS.

### Added

- **Background picture.** Settings › Appearance › Background picture lays a picture (PNG, JPEG, GIF, WebP) behind the app, with how it fits (fill, fit whole, tile), how opaque the app's surfaces are over it and how much it is blurred. Every window, the browser's and the desktop app's, shows the same one.

### Removed

- **Intel Macs are no longer supported.** 0.5.0 is the last release with an Intel Mac app and command-line binary; the Homebrew cask installs on Apple silicon only.

### Fixed

- In a see-through desktop window (Glass or Clear material) the SQL editor, its gutter and the results grid painted the window's translucent background two or three times over, so they came out darker than the rest of the page; they now lie on the page's background once, as the results' empty area does.

## [0.5.0] - 2026-11-11

Backups and restores run on the server: every row of every table, binary values whole, and restores in one transaction several times faster.

### Added

- **Restore in one transaction.** The restore window's **Run in one transaction** commits once at the end instead of after every statement, so a dump of single-row `INSERT`s restores several times faster (200,000 into SQLite: 7.5 s instead of 48 s), and a failure or a stop rolls the whole restore back. MySQL, MariaDB and Oracle still commit at each DDL statement, so only what follows the last one rolls back there. A file with its own `BEGIN`, `COMMIT` or `ROLLBACK` stops at that statement in this mode. Not offered on engines without transactions.

### Changed

- **Backups and restores run on the server.** A backup no longer stops at 200,000 rows per table: the TablePeek server reads each table in one pass straight from the database, instead of the page reading it 5,000 rows at a time by `OFFSET`, and writes the `INSERT`s into a download while it reads, so every row of every table is included, memory stays flat however large the tables are, and a backup can be stopped from its window or the jobs panel. A restore sends its file to the server once; the server splits it with the same rules as the editor and runs each statement while the rest of the file is still arriving, instead of the page sending one request per statement.

### Fixed

- Backups wrote a binary value over 16 KB as the text `<blob N bytes>` the grid shows in its place, so restoring the backup lost those bytes. A backup now writes every binary value whole, on every engine.

## [0.4.0] - 2026-11-10

Write SQL with AI from your own ChatGPT subscription, Codex CLI or Gemini API key; restore SQL dumps of any size; floating surfaces that never show the grid through their text; and TablePeek is now free software under the AGPL-3.0.

### Added

- **Write SQL with AI, using your own model.** Off until turned on in Settings › AI, which has one model picker across the connections ready to use, as `model · connection`, and below it the connections grouped by model family, each set up on its own: for GPT, your **ChatGPT subscription** (**Continue with ChatGPT** signs in through OpenAI, no API key; requests count toward your Go, Plus or Pro plan, with **Manage usage**, sign-out and account switching), or the **Codex CLI** installed and signed in from a terminal on your machine, on its own plan (each row says whether it is connected and what it can do, or shows the exact command to run with **Copy** and **Check again**; TablePeek stores nothing for it); its answers arrive all at once after about 6 s. For Gemini, an **API key** from Google AI Studio (kept in the OS keychain, never shown again; replace or delete it), with a note on the free tier's daily limits and data use. Each connected row shows the email it is signed in with, then its plan and workspace; a **Usage** section shows how much of each connection's limits is used, with a bar and when it resets (Codex live from the CLI, ChatGPT from its answers, Gemini counted by TablePeek since Google doesn't report it), and the AI box and the model picker show what is left of the most urgent one. An Anthropic API key (for Claude), an OpenAI API key, OpenRouter, Ollama and LM Studio are listed as coming soon. Each provider's models are read from the provider, searchable, with room to enter one that isn't listed. In a SQL query tab, `Mod+E`, the **AI** button under the editor or the command palette opens a small box in the editor at the cursor (Cursor-style inline edit), which shows the model and switches it: describe the query in any language and the SQL streams straight into the editor as a highlighted pending change, over the selection or on new lines, each statement under a `--` line summing up what it does. `Tab` or `Mod+Enter` accepts it (one `Mod+Z` undoes all of it), `Esc` puts the text and selection back exactly, and a follow-up request rewrites it; nothing is run. While it waits the box says whether it is reading the schema or waiting on the model, with the seconds so far, and afterwards where the time went (schema, first reply, total); the schema is reused for two minutes, and Gemini's thinking models are asked for low reasoning effort. Answers that may change data are marked (each statement is checked, so several reads are not). A provider's request limit is told in a line (which model's limit, per day or free tier when the provider says, and when it works again), with what to do and the provider's full text under Details. **Suggest as you type** (a second opt-in) shows gray ghost text after a pause at the end of a line, from its own **Autocomplete model**, a ChatGPT or Gemini one (a CLI takes seconds per answer; a Flash-Lite-class Gemini model answers in about a second): `Tab` inserts it, `Mod+→` takes a word, `Esc` dismisses it, and a `-- request` comment followed by `Enter` brings a whole statement; failures show quietly by the AI button. Enter, `Mod+Enter`, `Mod+E` and running pressed while a Korean syllable is still being composed now act once it is committed instead of being dropped. The box is keyboard-only friendly and announced to screen readers. Only the schema (names, types, keys, foreign keys), the request and the selected SQL (with suggestions, the text around the cursor) go to the provider, never rows. Works with every SQL engine, CQL included.
- **Pick every table with `Mod+A`.** With a table focused in the sidebar, `Mod+A` picks all the tables the list shows (just the search's matches while searching) for exporting, copying, truncating or dropping together, instead of selecting the page's text.
- **License: AGPL-3.0.** TablePeek is now free software under the GNU Affero General Public License, version 3 only; the license text ships in the release archives.

### Fixed

- Switches in Settings showed no knob while off, only an empty grey track; the knob now sits on the left when off and slides right when on.
- Floating surfaces no longer show what is under them through their text. In the desktop app's see-through window, error toasts, the error strip over a result, tooltips, the sidebar's table card, the staged-edits bar, the in-grid editor, the lock screen and sticky table headers took the window's opacity, so the grid or the desktop showed through; they now keep the theme's opaque colours. With the glass or clear material, menus, lists, dialogs, Quick Look and the settings sheet stay at least 60% opaque over their blur, and are opaque where nothing is blurred (clear with less than 8 px of blur, or one inside another, like the panel beside the SQL completion list or a menu in the settings sheet); toasts and banners turn to glass too and keep their red or yellow tint.
- In the panel beside the SQL completion list, longer labels ("References", "Referenced by" in English) ran into their values or broke over two lines; the label column now takes the width of the longest label.
- Restoring a large SQL dump failed: a multi-gigabyte file stopped at once with "The I/O read operation failed.", and a statement over 2 MB (a dump's multi-row `INSERT`) with "HTTP 413". A restore now reads its file a piece at a time and runs each statement as it is split off, so any size works (a 5.3 GB dump splits with under 100 MB of memory), statements of any length reach the database, and progress shows statements run and bytes read. Queries run from the editor have no 2 MB limit either.
- The restore window's preview of the file is now shown in the editor's colours, with line numbers.

## [0.3.4] - 2026-11-05

### Added

- **Reorder columns by dragging their headers.** Drag a header sideways and the column lifts and follows the pointer while the others slide aside to show where it lands; the grid scrolls near its edges, release drops it, `Esc` sends it back. A short press still sorts or selects and the header's edge still resizes. `⌥←`/`⌥→` moves the current column one place. Staged edits, the selection, widths and sorts stay with their columns, and copy, export, Quick Look and the row detail panel follow the new order. A table tab keeps the order as its column order (shown in the Columns picker) across paging and refreshes without reading the rows again; a query result keeps it until it runs again. Reduce motion makes the moves instant.

## [0.3.3] - 2026-11-05

### Changed

- **⌘R refreshes in the desktop app**: the schema is read again and the table in front reloads (F5 still works). A browser tab keeps ⌘R for reloading the page unless you bind it in Settings › Shortcuts. Shortcuts are now saved as the ones you changed only, so a Refresh you never changed follows each place's default; a Refresh left at the old default picks up ⌘R in the app once.
- **The row detail panel (⌘I) colors values by type** like the data grid: numbers, booleans, dates, times, UUIDs, binary and enums in their type colors, JSON objects and arrays token by token, and NULL in the grid's NULL color. With "Color by type" off, values read plain. The MongoDB table view's shared values for several selected rows are colored the same way.

### Fixed

- Refreshing a MongoDB or Elasticsearch collection whose cards hold unsaved edits (F5, ⌘R in the app, or the footer's refresh button) now asks before discarding them; Cancel keeps the edits and the page, Discard drops them and reloads. Before, the reload kept the drafts over the documents read again.
- Moving through a table with the keyboard highlights the current cell's row; before, the highlight stayed on the row under the mouse pointer.

## [0.3.2] - 2026-11-04

### Fixed

- The update status in Settings › General no longer breaks in a narrow sheet: with a release downloaded, its text broke after every word and Check now spilled out of the card. The buttons now move to a line of their own, right-aligned, when they don't fit beside the text.

## [0.3.1] - 2026-11-04

### Added

- **Floating surface opacity** (Settings → Appearance → Material, 90% by default, shown when the material isn't Solid; searchable as "floating"). It sets how opaque Quick Look, dialogs, the command palette, menus and pickers and the settings sheet are, apart from the window's opacity, and applies live as the slider moves.

### Fixed

- **Quick Look stays readable under Glass and Clear.** Its large view wasn't one of the glass surfaces, so in a see-through window it took the window's opacity with no blur (at a low opacity, all but invisible), and its popover's glass grew fainter as the window's opacity went down. Both now use the floating surface opacity with the glass blur, the date picker too.
- **Quick Look and the settings sheet no longer overlap.** With Settings open, the Quick Look popover is placed within the app area left of the sheet (pointing at its cell when there is room), the large view fills that area only, and both follow the sheet's edge as it is resized; clicking the sheet no longer closes Quick Look. Dialogs, the command palette, error toasts, flash notes and the sign-in and file-dialog banners keep to the same area, and menus, pickers and tooltips opened over the app stay left of the sheet.
- ⌘, opens and closes Settings with Quick Look open too.

## [0.3.0] - 2026-11-04

Loading shows as gauges that fill the box that waits, and Reduce motion becomes a TablePeek setting that no system preference overrides.

### Added

- **Reduce motion setting** (Settings → Appearance → Display, off by default). On, every transition and animation is instant: tabs, dialogs, menus, home drag and drop, the schema tree, counts, and the home backdrop as a still frame; turning it on or off applies at once in every window.

### Changed

- **Motion and transparency follow TablePeek's settings only.** The system's "Reduce motion" no longer changes anything; use the new Reduce motion setting. The system's "Reduce transparency" no longer forces Solid: the Material setting alone decides. The desktop app no longer reads it, and `GET /api/window` no longer returns `reducedTransparency`.
- **Loading shows as a gauge filling the box that waits, instead of a spinner.** A saved connection's row on home fills with the connection's color while it connects. A working tab is a gauge of its own color: an open connection's tab in the top bar while it reconnects or is entered, a query tab, a table tab while its rows load and MongoDB/Elasticsearch tabs while they run empty their highlight and fill back up in it from the left, background tabs included (an Elasticsearch console request answered 4xx or 5xx ends as an error). Buttons that wait (Apply changes, dialog buttons, refresh and delete), the "Running…" pill over results, the table count and a step-by-step page walk or count (with its real progress) fill the same way. Without known progress the gauge eases toward 90% and keeps creeping with a glint at its edge; it races to full on success, flashes red and drains on an error, and drains on a cancel. Under Reduce motion a busy box is half tinted, without movement.

## [0.2.0] - 2026-11-04

A desktop app for macOS and Windows (also through Homebrew) that updates itself, settings rebuilt the way Tern does them, Tern's themes and color tables, a large JSON explorer, live setting previews, and motion throughout.

### Added

- **Desktop app for macOS and Windows** (`crates/tablepeek-desktop`, Tauri 2). It starts the same server inside the app on a free port with the same `~/.tablepeek` settings folder, and shows it in native windows: links to other sites open in the system browser, "Open in new window" opens another app window, exports and GridFS downloads go to the Downloads folder (numbered when the name is taken), and file drops reach the page. On macOS ⌘W, ⌘T, ⌘N and ⌘R stay with the page (Close Window is ⇧⌘W). Release builds are ad-hoc signed on macOS and unsigned on Windows; [docs/INSTALL.md](docs/INSTALL.md) covers the first launch.
- **The desktop app updates itself.** When the update check finds a newer release (and checks are on and the release isn't skipped), the app downloads it in the background and checks its updater signature, with no click. Once it is ready, a **Restart to update** pill arrives in the top bar and on the home screen with a wash of color (it just appears with reduced motion); hovering shows the version, a click installs it and relaunches, a failure shows beside the pill and clicking tries again, and right-clicking offers the release notes or skipping the version. Settings > General shows the same state (downloading with its percent, downloaded) with **Check now** and the same button. The app looks again every hour while it stays open (GitHub is still asked at most once a day), keeps a release already downloaded, and replaces it when a newer one appears. `GET /api/update` reports `installable` and `install` (`idle`, `checking`, `downloading`, `ready`, `installing`, `error`); `POST /api/update/install` installs the downloaded release, and `/api/version` reports the desktop build as `dist: "desktop"`.
- Releases also publish `TablePeek-<tag>-<target>.dmg` (macOS arm64, x64), `TablePeek-<tag>-x86_64-pc-windows-msvc-setup.exe`, the updater bundles with their `.sig` signatures, and `latest.json` for the updater. `make desktop` runs the app from source and `make desktop-bundle` bundles it.
- **Homebrew cask for the desktop app**: `brew install --cask extransload/tap/tablepeek`. Each stable release updates it in [Extransload/homebrew-tap](https://github.com/Extransload/homebrew-tap); it clears the download quarantine so the unsigned app opens without a Gatekeeper prompt.
- **Reorder connections on the home screen** by dragging them within a group, or into another group at a chosen spot, the top of the list included; groups reorder the same way, and ⌥↑/⌥↓ move the focused connection or group. The order is kept in `~/.tablepeek/ui-state.json` and the connection picker follows it. Previously a dropped connection took its place by last use, so it could not be put at the top.
- **Large view for JSON in Quick Look.** "Expand" (⌘↩ in the cell popover) opens the value filling the window: a tree that stays responsive with hundreds of thousands of nodes (expand all, collapse all, expand to depth 1–5 or press 1–9), search across keys and values with a match count and ↩/⇧↩ to step through, a breadcrumb with Copy path and Copy value, long strings shown in full, and a Raw view that indents the stored text without rounding big numbers. Esc goes back to the popover. Works for JSON/JSONB columns and MongoDB documents.
- **Window material: Solid, Glass or Clear** (Settings → Appearance), with an opacity and, for Clear, a blur radius. Dialogs, the command palette, menus, pickers and the settings sheet turn to tinted glass over the app. In the desktop app the window itself becomes see-through: macOS vibrancy for Glass, the desktop blurred without the system tint for Clear (Windows: Mica and Acrylic). The page asks for it through `GET/PUT /api/window`; a browser tab reports that its window can't be see-through. Every open window and tab follows a material (or any other setting) changed in another. The system's "Reduce transparency" makes every material solid; on macOS the desktop app reads it itself (WebKit doesn't report it to the page) and `GET /api/window` passes it on as `reducedTransparency`.
- **An animated home.** Behind the connection home a table runs as a floor to the horizon, its rows flowing toward you in the theme's type colors; the pointer is a lens that lifts the cells under it and shows their values, and a click sends a ripple out. First run gets the full show (the wordmark's "Peek" peeks up, the actions rise in turn, the New connection button leans toward the pointer); the connection list gets a dimmer, slower floor without values. One 2D canvas, capped at 60 fps (30 behind the list), paused while the page is hidden and stopped off the home; with reduced motion it is a still frame.
- **Dark Noir and Light Noir themes.** Dark Noir is the look of the author's Tern terminal theme: Dracula-style surfaces, a vivid 16-color table (green strings, yellow numbers, pink keywords, cyan functions and dates, blue types, grey `NULL`) and a teal `#287D8E` accent. Light Noir keeps the same hue in each role on cool light surfaces, every text color at 4.5:1 or better on every surface.
- **Tern's themes** (oh-my-pi's 102 theme files, MIT-licensed, in `web/src/themes/tern`) as a Tern group in the theme pickers, dark and light. The build converts them to color tables and surfaces (`virtual:tern-themes`, an 11.9 kB gzipped chunk) loaded only when Settings opens or a Tern theme is saved; text colors too faint on their background (most light themes' ANSI colors, some accents and secondary text) are darkened or lightened to stay readable.
- **Import a Tern theme file** ("Import Tern theme…" in either theme picker): a Tern theme CSS becomes the theme of its mode, named after the file, from the oh-my-pi theme it `@import`s with its `--tv-bg`, `--tv-fg`, `--ansi0`…`--ansi15` and surface variables over it; its other rules are skipped. Imported themes are kept in `~/.tablepeek/ui-state.json`, listed under "Imported" in the picker, and can be removed there.
- **Color table on the theme page**: the current theme's background, foreground and 16 colors as swatches. Syntax and value colors map to the slots, so a picked color carries to every part mapped to it; picks are saved per theme, and in the settings sheet the table is one row (⏎ in, arrows between swatches, ⏎ opens the picker, ⌫ puts one back, ⌫ on the row puts all back).
- **Settings menus preview live.** Moving over a theme, font, font size or syntax preset (with the pointer or ↑↓) shows it in the whole app at once (data table, SQL editor, sidebar, window material), a light theme even while dark is shown and the other way round; a click or ⏎ saves it, and closing the menu without picking (Esc, Tab, a click elsewhere, closing Settings) puts the saved look back. Previews are never saved or sent to other windows.
- **Motion throughout, in Tern's manner** (one set of durations and spring curves in `styles.css`, `web/src/motion.ts` for what CSS can't do; only transforms and opacity move). With the system's reduced motion everything is instant.
  - **Home drag and drop.** A dragged connection lifts off the list as a glass card that follows the pointer, leaning into sideways moves; the rows part to open a gap where it will land (the gap is the marker), and on release it springs into place. A folded or empty group under it lights up and pulses, the card thins over it, and a drop there falls into the folder, which bounces. A dragged group travels as its header with its rows stacked behind, and its rows unfold where it lands. Esc, or leaving the list, springs it back. ⌥↑/⌥↓ moves glide, and folding a group rolls its rows in and out. Dragging is pointer-driven now, so it works the same in the desktop app's WebKit.
  - **Liquid tabs.** Switching query/table or connection tabs pours the highlight toward the new tab, its leading edge first and its tail catching up; a new tab buds out of the one beside it, a closed one melts into the neighbour taking its place, and the rest slide over.
  - **Overlays share one motion.** Dialogs and the command palette spring up out of a dim that fades in by its color (so a glass dialog is blurred from its first frame), and leave with a quick fade and shrink. Menus, pickers, selects, context menus and popovers grow out of what opened them (the point nearest the pointer or the focused control) and fade back toward it; editor tooltips and hover tooltips drop in. The settings sheet slides in from the right edge on a spring, glass the whole way, and slides back out. Error toasts spring in from the right edge, the others moving aside as one comes or goes, and slide out when closed; the "nothing to run" note rises in and fades. Closing is unchanged (focus goes back at once): what plays is an inert copy.
  - **Panels and the schema tree.** Tree nodes and sections unroll and roll up (a short list's rows drop in one after another, a long one just fades), the sidebar, row detail panel and console slide in and out from their edges, structure, definition and plan views fade in, and Quick Look grows into its large view and shrinks back.
  - **Rolling numbers.** Row counts, query times, the page range, sidebar and group counts, the jobs badge and the pending-edits count roll only the digits that change, up or down. A query's status turns into its result: "Running…" becomes ✓ with the row count and time, or the error.
  - **The Restart to update pill** unfolds from its icon with a flood of accent color, a sweep across and a ring of glow, its words sharpening into focus one by one.

### Changed

- **Every font and color setting is on Settings › Appearance**, grouped into cards: Theme (mode, light and dark theme), Colors (accent, color table), Syntax colors (preset and colors, with the editor preview), Value colors (type colors and their colors), Fonts (interface, code, editor and table fonts with their sizes), Material and Display. The SQL Editor page keeps keyword case and the Data Table page the maximum rows and query time limit; search still finds every setting by its old words.
- The README is now a short page with install steps and screenshots. The details moved to [docs/INSTALL.md](docs/INSTALL.md) (downloads, first launch, updating), [docs/GUIDE.md](docs/GUIDE.md) (databases, features, MCP, security), and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (architecture, building, tests).
- The JSON tree in Quick Look drops the type glyphs (Aa, #, ✓, ∅, {}, []) in front of every key: values keep their type colors, objects and arrays show a muted member count after the key (`address {3}`, `tags [3]`), array positions are muted, and hovering a row shows its type.
- **Settings is a keyboard-first sheet docked to the right edge**: it takes its width from the app, which keeps working beside it (its shortcuts too, while focus is outside the sheet), rather than floating over it. ⌘, opens and closes it from anywhere. ↑↓ move between settings, ←→ switch pages, ⏎ or Space flips a switch, steps a choice or opens a menu, typing searches every page, ⌫ resets a setting marked as changed from its default, and Esc steps back (out of a field, clears the search, then closes). Tab stays in the sheet, and the sheet's edge resizes it by drag or ←→; its width is remembered.
- **Settings are laid out like Tern's.** The pages are General (language, updates, activity-log retention), Appearance, SQL Editor, Data Table, Import & Export, Shortcuts and Security; the Theme and Sidebar pages are gone. Appearance holds the theme, accent, color table, fonts, material and display settings. **Theme**: Mode is Light, Dark or System, with a light theme and a dark theme picked separately; System follows the operating system's mode live (the desktop window too, through a new `system` field in `PUT /api/window`). Each theme row opens a compact searchable picker with swatches (type to filter, ↑↓, ⏎, Esc) that also holds Tern's themes, the imported ones and "Import Tern theme…", in place of the inline gallery. The accent follows the theme shown unless one is picked. **Fonts** cascade as Tern's do: Font and Font size for the interface (the sidebars follow it), Code font for monospaced text (SQL editor, data table, code labels) with a size that follows Font size, and an Editor font and a Table font that follow the code font unless set apart; one searchable font picker serves them all. **Search**: "Search settings ⌘F" finds rows on every page in Korean or English, lists them under a small page-name eyebrow with the match highlighted, offers a page by its name, and says "Try a shorter word, or the name of a page." when nothing matches. Notes under settings are shorter. Earlier settings move over on first start: the saved theme becomes the theme of its mode (System if it was the default), an accent that was the theme's own follows the theme, the SQL editor's font and size become the code font's, and the data table's and sidebar's become the table font and the interface font only where they differed.
- The connection home is pared down. With nothing saved it shows the wordmark, one line, three buttons (New connection…, Open SQLite file, Import connections…) and a "Look around with demo data" link; the keychain note, the driver chips, the "what you'll need" box, the tech line, and the `make run DEMO=1` hint are gone. With connections, the search bar carries a New connection button and a … menu (new group, open SQLite file, import, export, database backup and restore, open demo) in place of the big backup/restore tiles.
- Less text in Quick Look and Settings. The large JSON view's right side now matches the popover's: the picked object's or array's members as labeled field boxes (key, type, value; nested values indented as stored), drawn only as they scroll into view, long values cut with "Show all", and a picked value as one box. In both, values (and the tree's) take the data table's colors by kind (string, integer, decimal, big integer, boolean, NULL), and objects and arrays in a box are colored token by token with faint punctuation. The popover's expand button and the settings page tabs are icons with their names in tooltips (Shortcuts gets a keyboard icon), and the update check in Settings › General drops its explanation and error box for a one-line reason under the status.

### Fixed

- Moved the test MySQL default port from 3307 to 3329 so it does not occupy a production proxy's port. Engine and server tests share the same port override.
- Pages opened as `localhost:<port>` now redirect to `127.0.0.1:<port>`, the launch address. The browser stores the token, settings, and workspaces per origin, so the two names used to show a stale token (`invalid_token`) and different settings. API calls still work under either name.
- Settings, language, workspaces and their tabs, drafts, column widths, panel sizes, and recent queries were lost whenever the server started on a different port, because the browser keeps them per origin. They now live in `~/.tablepeek/ui-state.json`, shared by every TablePeek on the machine; each address imports once what the browser kept for it there, for keys not saved yet. Several open windows (browser tabs, desktop windows, a CLI server alongside the desktop app) keep each other's changes instead of writing back stale copies.

## [0.1.0] - 2026-10-30

The first versioned release of TablePeek: a local-first database client with a Rust engine and a browser UI.

### Added

- **Engines.** SQLite, PostgreSQL, MySQL/MariaDB, CockroachDB, SQL Server, Oracle (pure-Rust thin driver, no Instant Client), ClickHouse, Cassandra, ScyllaDB, MongoDB, Elasticsearch, and OpenSearch.
- **Connections.** Saved profiles in `~/.tablepeek/store.json` with passwords in the OS keychain; TLS with CA and client certificates; SSH and HTTP tunnels; environment badges and colour-coded tabs; groups on the connection home; password-sealed `.tablepeek` export and import.
- **Data grid.** Canvas grid fed by Arrow IPC streaming, with filter conditions or a raw `WHERE`, multi-column sort, paging, remembered column widths, foreign-key jumps, type colours, primary-key cell edits, row insert/duplicate/delete, `DEFAULT`/`NOW()` set on the server, and explicit transactions.
- **Quick Look.** Value editor, JSON tree, encoding/HEX inspector, and the row a foreign key points to.
- **Query workbench.** CodeMirror 6 editor with schema-aware completion (joins from foreign keys, function signatures, templates), query tabs, snippets, history and favourites, safe mode for unqualified `UPDATE`/`DELETE`, visual `EXPLAIN` plans, cancellation, and chart and pivot views.
- **Transfer.** CSV/JSON import; CSV/JSON/XML/SQL export; SQL dump and restore, all as cancellable background jobs.
- **Schema and server tools.** Sidebar tree of tables, views, functions, triggers and sequences; Structure and DDL tabs; table and database creation; server info with sessions; an ER diagram.
- **MongoDB workbench.** Documents, Aggregation, Schema, Validation, Indexes, Explain and Changes tabs; mongosh tabs; import and export; GridFS; Atlas Search indexes; a performance tab.
- **Search engines.** Query DSL, SQL, and a Dev Tools console for Elasticsearch and OpenSearch.
- **MCP.** `tablepeek mcp`, a stdio MCP server with read-only schema and query tools for SQL engines, MongoDB, and the search engines.
- **Settings and themes.** Settings grouped by the part of the screen they change, per-area fonts, 50 built-in themes plus Base16/VS Code theme import, and an English and Korean interface.
- **Security.** Loopback-only listener, a per-run access token, and Host header checks.
- **Releases.** Prebuilt archives for macOS (Apple silicon and Intel), Linux (x86_64 and aarch64), and Windows (x86_64) on GitHub Releases with `SHA256SUMS`, beside source builds.
- **Version and updates.** `tablepeek --version` and `GET /api/version` report the version, commit, build kind (release or source), and target. An in-app notice says when a newer stable release is out, with a link to its notes, update steps for release and source installs, and "skip this version". GitHub Releases is checked at most once a day and nothing is shown when offline. Turn the check off under Settings > General or with `TABLEPEEK_NO_UPDATE_CHECK=1`; `TABLEPEEK_UPDATE_URL` points it at another endpoint.

[Unreleased]: https://github.com/Extransload/TablePeek/compare/v0.24.0...HEAD
[0.24.0]: https://github.com/Extransload/TablePeek/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/Extransload/TablePeek/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/Extransload/TablePeek/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/Extransload/TablePeek/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/Extransload/TablePeek/compare/v0.19.6...v0.20.0
[0.19.6]: https://github.com/Extransload/TablePeek/compare/v0.19.5...v0.19.6
[0.19.5]: https://github.com/Extransload/TablePeek/compare/v0.19.4...v0.19.5
[0.19.4]: https://github.com/Extransload/TablePeek/compare/v0.19.3...v0.19.4
[0.19.3]: https://github.com/Extransload/TablePeek/compare/v0.19.2...v0.19.3
[0.19.2]: https://github.com/Extransload/TablePeek/compare/v0.19.1...v0.19.2
[0.19.1]: https://github.com/Extransload/TablePeek/compare/v0.19.0...v0.19.1
[0.19.0]: https://github.com/Extransload/TablePeek/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/Extransload/TablePeek/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/Extransload/TablePeek/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/Extransload/TablePeek/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/Extransload/TablePeek/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/Extransload/TablePeek/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/Extransload/TablePeek/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/Extransload/TablePeek/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/Extransload/TablePeek/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/Extransload/TablePeek/compare/v0.10.1...v0.11.0
[0.10.1]: https://github.com/Extransload/TablePeek/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/Extransload/TablePeek/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/Extransload/TablePeek/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Extransload/TablePeek/compare/v0.7.3...v0.8.0
[0.7.3]: https://github.com/Extransload/TablePeek/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/Extransload/TablePeek/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/Extransload/TablePeek/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/Extransload/TablePeek/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Extransload/TablePeek/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Extransload/TablePeek/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Extransload/TablePeek/compare/v0.3.4...v0.4.0
[0.3.4]: https://github.com/Extransload/TablePeek/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/Extransload/TablePeek/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/Extransload/TablePeek/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/Extransload/TablePeek/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/Extransload/TablePeek/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Extransload/TablePeek/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Extransload/TablePeek/releases/tag/v0.1.0
