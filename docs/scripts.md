# Scripts

What each userscript does. Install links are in the [README](../README.md#install).
Some scripts have settings, as constants at the top of the file: edit them in
your userscript manager. An update from Greasy Fork overwrites the edit.

## À portée de tram

### [`tram/worst-destination.user.js`](../userscripts/tram/worst-destination.user.js)

Choose any city on [À portée de tram](https://tram.camilleroux.com/), then open
**Comparer les destinations (trajet le plus long)**. The comparison starts with
the main map’s departure pin as its first destination. Click or tap the
comparison map to add another destination, or choose an address in the site’s
search and click **Ajouter le départ de la carte**. Use **Retirer** to remove a
destination.

Each point is colored by the longest estimated transit trip from that point
to any selected destination. Inside the 30-minute contour, you can reach every
selected destination in 30 minutes or less. Use **Bus** to include bus routes,
**Échelle** to adjust the color scale, and **Isochrones** to choose which time
contours appear.

## Deezer

### [`deezer/mini-lyrics.user.js`](../userscripts/deezer/mini-lyrics.user.js)

Start a song and click the **Mini lyrics** icon (**Mini-paroles** in French)
in the Deezer player. The panel shows the title, artist, album, cover, and lyrics.
Timed lyrics highlight and scroll to the current line. Plain lyrics can be
scrolled by hand. The panel follows the player when a new song starts.
Use the controls below the track details to go to the previous or next track,
play or pause, add or remove the current track from your favorites, and adjust
the volume.

With Pitch monitor installed, use **Song** and **Voice** at the bottom of Mini
lyrics to start or stop pitch analysis and see both notes as you sing.

In Firefox, open **Mini Window**, choose **Move selection**, and drag around
the panel. Confirm with **Move to Mini Window**. Use **Put tab back** to
return to Deezer, then click **Mini lyrics** again to hide the panel.
[Firefox Mini Window instructions](https://bugzilla.mozilla.org/show_bug.cgi?id=2090469#c0)

### [`deezer/pitch-monitor.user.js`](../userscripts/deezer/pitch-monitor.user.js)

Click the **Pitch monitor** waveform icon in the Deezer player. In Firefox,
click **Song** and play a track. In desktop Chrome or Edge, click **Song**,
select the Deezer tab, and turn on tab audio in the browser’s picker.
The chart sits on the cover-art side when Deezer’s full-screen lyrics are open.

Click **Voice** to add your microphone. Headphones keep the song out of
the microphone. Use the info icon for input details.

The amber bands show up to eight seconds of estimated song notes. The teal
line shows your voice. With both inputs active, the readout shows how many
cents sharp or flat you are against the song. It marks a difference of up
to 20 cents as in tune. The comparison includes the octave.

The song estimate follows the dominant pitch in the full mix. An instrument
can take over the reading, and noisy passages or dense chords can leave gaps.
The browser processes audio locally. Click either input again to stop it.
Closing the last open userscript panel stops both inputs.

## Demonic Scans

### [`demonicscans/declutter.user.js`](../userscripts/demonicscans/declutter.user.js)

Hides the no-ads activation notice and the subscription popup on first load.
On the home page, it hides the advertising space, the **Veyra: Gates of
Eclipse** banner, and **Latest Novel Updates**. On chapter pages, it hides the
Discord widget, the announcement image above it, the image-loading fallback
button, the no-ads membership panel, and the **Tags** footer.

### [`demonicscans/favorites.user.js`](../userscripts/demonicscans/favorites.user.js)

Keeps a list of favorite titles on [Demonic Scans](https://demonicscans.org),
without an account. Made for a phone's browser: Violentmonkey runs on Firefox
for Android.

Each title page gets an **Add to favorites** button under the site's own
Bookmark button, and a star in the navigation bar opens the list: each title
with its cover, its latest chapter (a link to it) and that chapter's date, most
recent first, dates of the last day highlighted. From a chapter being read, the
list also offers to add its title. Opening the list reads again the latest
chapters read more than an hour ago (`STALE_MS`), and its refresh button reads
them all; the star of a row removes the title, with an **Undo**, and the
phone's back button closes the list. The favorites are kept in the site's
storage on that browser only: clearing the site's data erases them.

## GitHub

### [`github/collapse-files.user.js`](../userscripts/github/collapse-files.user.js)

Collapses deleted files, lockfiles, test files and config files in GitHub pull
request diffs (**Files changed**, classic `/files` and new `/changes` views,
and a pull request's commits), commit views (`/commit/<sha>`) and compare views
(`/compare/<base>...<head>`), including those loaded later as
the page scrolls, and tags each one after its name: a red **deleted**, a grey
**lock**, a green **test** or an orange
**config**. A file gets one tag, in that order, so a deleted config file is
tagged **deleted**.

- Deleted files are read from the page: the header of the classic view, or the
  diff summaries in the data of the new pull request and commit views (fetched
  once per page after a navigation inside GitHub). A commit view embeds only
  its first files, so a deleted file it loads later as the page scrolls is not
  tagged **deleted** (it is still collapsed if it is a lock, test or config
  file).
- Lockfiles are the names of `LOCKFILE_NAMES` (`package-lock.json`,
  `pnpm-lock.yaml`, `yarn.lock`, `Cargo.lock`, `go.sum`, `poetry.lock`…).
- Test files are named `<name>.<pattern>.<ext>` with the patterns of
  `TEST_FILE_PATTERNS` (`test`, `spec`, `e2e`, `e2e-spec`, `cy`), `*_test.go`,
  `*_spec.rb`, `test_*.py` or `*_test.py`, or sit under one of
  `TEST_DIRECTORIES` (`__tests__`, `__mocks__`, `__snapshots__`, `test`,
  `tests`, `spec`, `e2e`, `cypress`).
- Config files are dotfiles (`.prettierrc.json`, `.oxlintrc.json`,
  `.editorconfig`, `.npmrc`…), `<tool>.config.<ext>` and `<tool>.conf.<ext>`
  files (`eslint.config.mjs`, `vite.config.ts`…), files under
  `CONFIG_DIRECTORIES` (`.husky`, `.idea`, `.vscode`, `.devcontainer`) and the
  names of `CONFIG_FILE_NAMES` (`tsconfig*.json`, `sonar-project.properties`,
  `renovate.json`, `dependabot.yml`, `biome.json`, `turbo.json`…). CI workflows
  are not config files.

If the diff has just one file or every file has a tag, the script expands
all files and keeps the tags visible. In mixed diffs, it collapses only
tagged files. Files you expand or collapse by hand stay that way until you
leave the diff.
A fork of
[Roxi3906's script](https://github.com/roxi3906/magic-monkey-scripts/tree/main/scripts/github-collapse-test-files).

### [`github/find-active-forks.user.js`](../userscripts/github/find-active-forks.user.js)

Adds an **Active forks** button to GitHub repository headers, opening
[active-forks](https://techgaun.github.io/active-forks/) for the repository in
a new tab. It is left out when the repository has no fork. A fork of
[Celuni's script](https://greasyfork.org/scripts/397171) for GitHub's current
header.

### [`github/fix-diff-overflow.user.js`](../userscripts/github/fix-diff-overflow.user.js)

Removes the extra page-wide horizontal scrollbar in GitHub's new **Files
changed** view in Firefox. Long lines can still scroll inside individual diffs.

### [`github/fold-comments.user.js`](../userscripts/github/fold-comments.user.js)

Adds a chevron button to the header of each review, comment, review comment and
description of GitHub pull requests (the Overview preview and the classic
conversation) and issues; it folds it down to its header (a review with its
comment and its threads), and Alt-click folds or unfolds every comment of the
page. Each choice is remembered.

### [`github/fold-profile.user.js`](../userscripts/github/fold-profile.user.js)

Folds the README (folded by default) and the pinned repositories on GitHub user
and organization profiles down to their headers; a chevron button in each
header unfolds it (next to the edit pencil on your own README), and each state
is remembered.

### [`github/hide-agents-tab.user.js`](../userscripts/github/hide-agents-tab.user.js)

Hides the **Agents** tab of GitHub repository navigation bars, its entry in the
overflow menu shown on narrow windows, the **Copilot** button (and its
dropdown) of the page header, the **Ask Copilot about this repository** button
in the README toolbar, the Copilot panel button of the pull request header, the
**Ask about this diff** button of each file in the pull request diff, the
**Ask Copilot about this file** button of the file view, and the **Copilot**
button of the comment box toolbar (pull request descriptions, comments and
reviews).

### [`github/hide-comment-toolbar.user.js`](../userscripts/github/hide-comment-toolbar.user.js)

Hides the formatting buttons of GitHub comment boxes (heading, bold, italic,
quote, code, link, lists, mention, reference and slash commands), the
**Saved replies** button and the **Paste, drop, or click to add files** button.
The **Add a suggestion** button of pull request diff comments stays. Keyboard
shortcuts such as Cmd/Ctrl+B still format the text, and pasting or dropping a
file on the text area still attaches it. The classic conversation
(`?overview=false`) keeps its toolbar.

### [`github/hide-sidebar-sections.user.js`](../userscripts/github/hide-sidebar-sections.user.js)

Hides the **Projects**, **Milestone**, **Development** and **Notifications**
sections of the sidebar of GitHub pull requests (the Overview preview and the
classic conversation) and issues, leaving the reviewers, assignees, labels and
participants.

### [`github/mermaid-viewer.user.js`](../userscripts/github/mermaid-viewer.user.js)

A port of [Mermaid JSDoc Viewer for GitHub](https://github.com/g-ongenae/mermaid-jsdoc-viewer-for-github).
Disable the extension when using this script to avoid duplicate badges.

Click 📊 beside a Mermaid fence in a JavaScript or TypeScript JSDoc comment
or in Markdown source (`?plain=1`) to preview the diagram. Scroll to zoom,
drag to pan, double-click to reset and press Escape to close. Click 🔀 to
compare the old and new diagrams when the contents changed. Scroll, drag
or double-click in either pane independently. The toolbar zoom and reset
buttons affect both panes together.

Works in unified and split pull request diffs (`/files` and `/changes`),
commits and comparisons. Expand hidden lines until the entire fenced block
is visible on the new side. Deleted diagrams have no badge.

Clicking a badge sends the diagram text (both versions for 🔀) to
`mermaid.ink` for rendering, including in private repositories. GitHub blocks
direct images from that domain, so the script requests them through
`GM_xmlhttpRequest`. **Open in Mermaid Live** opens the selected version
in the editor at `mermaid.live`.

### [`github/notifications-hide-repos.user.js`](../userscripts/github/notifications-hide-repos.user.js)

Adds a **Hide** button to the header of each repository group of the GitHub
notifications page; the repository's notifications stay hidden after a reload.
A crossed-out eye next to the repository in the sidebar shows it again, and
filtering on the repository still lists its notifications. Hiding is
display-only: hidden notifications still count in the inbox badge.

### [`github/pr-hide-bots.user.js`](../userscripts/github/pr-hide-bots.user.js)

Adds a **Hide bots** button to pull request conversations: left of
**All / Unresolved / Mine** on the Overview preview, in the page header on the
classic conversation (`?overview=false`). Unlike GitHub's own **Show AI and bot
comments** filter, it keeps the SonarCloud and algoanbot reports (OpenAPI
changes…) and hides the replies Claude wrote.

It hides the comments and reviews of bots and AI reviewers (Copilot,
CodeRabbit, Claude…, but not SonarCloud, Socket and algoanbot), the replies
posted with a `Co-Authored-By: Claude … <noreply@anthropic.com>` signature or a
`🤖 Generated with Claude Code` footer, the `@claude review`,
`@coderabbitai review` and `@coderabbitai full review` commands, the resolved
threads and the timeline events (labels, review requests, draft/ready…; the
Overview moves them to the sidebar's Activity). It leaves the description,
the commits, the human comments and reviews, the linked or mentioning issues
and pull requests, and the merge. A thread a human answered stays, with the
comment it answers. The button shows how many items are hidden, and the choice
is remembered.

### [`github/pr-image-zoom.user.js`](../userscripts/github/pr-image-zoom.user.js)

Shows the image files of GitHub pull request diffs (**Files changed**) as
thumbnails of 200 pixels high (`THUMB_HEIGHT`) instead of GitHub's full-size
viewer; a changed image shows its **Before** and **After** versions side by
side, and a **Compare in GitHub's viewer** button brings back GitHub's 2-up,
Swipe and Onion Skin views for that file. Hovering a thumbnail, or an image of
the description, a comment or a review, shows it bigger in the middle of the
window: at its own size, at most as large as the window, and only when that is
clearly bigger than on the page. It shows after 300 ms of hover (`DELAY_MS`)
and closes when the pointer leaves the picture, on a click or with Escape;
clicking a thumbnail opens the image in a new tab. Where a thumbnail cannot
load, GitHub's viewer comes back.

### [`github/readme-tab.user.js`](../userscripts/github/readme-tab.user.js)

Moves the README of GitHub repositories (and directories) into its own
**README** tab, first in the repository navigation bar: **Code** shows the
files only, **README** shows the README with its License / Code of conduct tabs
instead of the files. The tab opens on `#readme-ov-file` (also the sidebar's
**Readme** link), so it can be linked to and survives a reload; from the other
tabs it goes to the repository home. The repository home opens on **README**
when it has one (unless reached through **Code**); directories open on their
files. Where the page has no README (a repository or directory without one, a
404 page), the tab is greyed out and Code is shown.

### [`github/repo-insights.user.js`](../userscripts/github/repo-insights.user.js)

Adds an **Insights** section under **About** in the sidebar of GitHub
repositories:

- **Lines of code**: lines added minus lines deleted over the history of the
  default branch, in every file (lockfiles and generated files included).
  GitHub does not count them for its largest repositories (shown as —).
- **Age**: since the repository was created.
- **Commits**: commits in the last 4 weeks, and a bar per week over the last
  26 weeks.
- **Bus factor**: the fewest people who made 80% of the commits
  (`BUS_FACTOR_SHARE`) after excluding recognized bots and AI accounts.
  Both counts use the top contributors GitHub returns. A dash means no
  human commits were found in that list.
- **AI contributions** appears when the list includes a recognized AI account.
  AI assistance credited only to a person is invisible to this check.
- **Dependency files**: the manifests found anywhere in the default branch
  (`package.json`, `go.mod`, `Cargo.toml`, `pyproject.toml`…).
- Labels for an archived repository, a fork, a single maintainer, or no commit
  in 4 weeks with open issues.

It needs no GitHub token: instead of the REST API (60 requests an hour without
a token), it reads the data GitHub's own pages use (the repository page, the
**Insights** graphs and the **Go to file** list), with your session, so it also
works on private repositories you can see. GitHub computes the graphs' data on
the first request: until then a row shows **computing…** and the next visit
fetches it again. The data is kept for 30 minutes (`FRESH_MS`), and older data
up to a day old is shown, marked **cached**, while it is fetched again; it is
stored in github.com's local storage. On very large repositories, the
contributors' data GitHub sends weighs tens of megabytes (28 MB for Linux). When nothing
can be read, the section says **Unavailable** and the browser console lists the
failed requests, prefixed with `[Repository insights]`.

A rewrite of
[Devanathan Sabapathy's script](https://greasyfork.org/scripts/584774), under
its Apache-2.0 license, for GitHub's current sidebar.

### [`github/upload-shortcut.user.js`](../userscripts/github/upload-shortcut.user.js)

Makes **Cmd+U** (**Ctrl+U** off macOS) open the file picker of the GitHub
comment box being typed in, like its **Paste, drop, or click to add files**
button: comments, review comments, and pull request and issue descriptions,
in the React editor and the classic conversation. It still works when
[`hide-comment-toolbar.user.js`](#githubhide-comment-toolbaruserjs) hides that
button, and leaves the shortcut alone outside comment boxes.

Settings: `MODIFIER`.

### [`github/useful-forks.user.js`](../userscripts/github/useful-forks.user.js)

Adds a **Useful** button before the **Fork** button of GitHub repository
headers, opening [useful-forks](https://useful-forks.github.io/) for the
repository in a new tab. It is left out when the repository has no fork. A
fork of [bethro's script](https://gist.github.com/bethropolis/31185edb520f0a64769881653ec0b757)
for GitHub's current header.

## Google

### [`google/calendar-weekend-colors.user.js`](../userscripts/google/calendar-weekend-colors.user.js)

Shades Saturday and Sunday in the day, week, custom and month views of
[Google Calendar](https://calendar.google.com/): the day columns, the all-day
row and the day headers. The shade follows the light and dark themes and does
not depend on the first day of the week. A rewrite of
[swyter's script](https://greasyfork.org/scripts/7322), which matches
Calendar's old `www.google.com/calendar` address and layout.

Settings: `WEEKEND_DAYS` and `SHADE_PERCENT`.

### [`google/maps-compare-routes.user.js`](../userscripts/google/maps-compare-routes.user.js)

Adds **Compare routes** to Google Maps on `google.com` and `google.fr`. Enter a
starting point and two destinations, choose one travel mode, and click **Open
both routes**. Maps displays the first route in the current tab and the second
in a new tab. If the browser blocks the new tab, the panel shows links to both
routes. Put the tabs side by side to compare the distance and estimated time.

The script uses regular Google Maps directions links and needs no API key. For
a future departure or arrival time, set the same time in each Maps tab.

### [`google/meet-float-controls.user.js`](../userscripts/google/meet-float-controls.user.js)

Gives the videos the whole window in a Google Meet call: the tiles stretch over
the room Meet keeps for its bottom bar and its 16:9 boxes (cameras are cropped
to fit, screen shares letterboxed), and the call controls with the reactions
row either float over the bottom of the video, fading out when the mouse rests,
or fold out of sight against the left edge, opening when the mouse touches it.
A button left of the controls switches between docked (Meet's own layout),
floating and side, and the choice is remembered. It also hides the Gemini
button at the bottom left.

Settings: `DEFAULT_MODE`, `SIDE`, `FILL` and `HIDE_GEMINI`.

### [`google/meet-keyboard.user.js`](../userscripts/google/meet-keyboard.user.js)

Drives a Google Meet call from the keyboard (it also runs on Google Chat and
Gmail's chat):

| Key | Action |
| --- | --- |
| **c** | open the chat with the cursor in its message box (**Esc** leaves it, **Cmd/Ctrl+Esc** closes the chat) |
| **m** | mute or unmute the sound of the call, not your microphone (which stays on **Cmd+D**); a red badge shows while it is off |
| **h** | hide your own video (Meet's **Minimize**, closing the notice that follows) or show it again |
| **v** | switch to the next layout: Auto, Tiled, Spotlight, Sidebar, then back |
| **f** | toggle full screen |
| **s** | toggle the captions |
| **t** | toggle the translation (closing Meet's panel afterwards) |
| **p** | present your screen |
| **l** | react with 👍 |
| **r** | open Meet's emoji picker with the cursor in its search; held, show Meet's nine reactions to pick with **1**–**9** |
| **?** | list the shortcuts, Meet's own included |

### [`google/slides-declutter.user.js`](../userscripts/google/slides-declutter.user.js)

Gives the slide more room in the Google Slides editor: it folds away the insert
rail on the right of the slide (Slide, Image, Media, Uploads, Convert to video,
all still in the **Insert** menu) and hands its room to the slide; a chevron at
the end of the toolbar, like the filmstrip one, folds it (`>`) and brings it
back (`<`), and the choice is remembered. It also closes the **Enhance this
slide** AI button under the slide whenever it shows up.

Settings: `FOLD_RAIL_BY_DEFAULT` and `CLOSE_AI_NUDGE`.

## Hacker News

### [`hackernews/keyboard.user.js`](../userscripts/hackernews/keyboard.user.js)

Drives Hacker News from the keyboard:

| Key | Action |
| --- | --- |
| **j** / **k** (or **↓** / **↑**) | move to the next / previous story, or comment in a discussion (highlighted, skipping folded replies) |
| **o** | open its link in a new tab (a comment's first link) |
| **d** | open its discussion |
| **f** | fold or unfold a comment with its replies |
| **n** | go to the next page |
| **.** / **t** | go to the top |
| **r** | reload |
| **h** | open the home page |
| **Esc** | leave the comment box |
| **?** | list the shortcuts |

## Jinka

### [`jinka/keyboard.user.js`](../userscripts/jinka/keyboard.user.js)

Reviews listing cards on Jinka's web app. The selected card has an outline.
If Jinka asks you to confirm a deletion, use **Tab** to reach **Supprimer** and
**Enter** to confirm.

| Key | Action |
| --- | --- |
| **J** / **K** | select the next / previous listing |
| **O** or **Enter** | open the selected listing |
| **Shift+O** | open the selected listing in a new tab |
| **←** / **→** | browse the selected listing's photos |
| **F** | add or remove the selected listing from Favorites |
| **S** | share the selected listing through Jinka's **Partager** action |
| **D** or **Delete** | delete the selected listing through Jinka's **Supprimer** action |
| **N** / **P** | go to the next / previous results page |
| **A** | go to **Ma recherche** (alerts) |
| **Shift+F** | go to **Favoris** |
| **?** / **Esc** | open the shortcut guide with **?**, close it with **?** or **Esc** |

### [`jinka/transport-map.user.js`](../userscripts/jinka/transport-map.user.js)

Open **Carte → Transports** to toggle Métro, RER, Transilien and tram lines,
motorways and the Périphérique. Hover over or click a listing pin for the walk
to a station, the transit trip to Châtelet–Les Halles and the drive to a motorway
entrance. Add a PRIM API token in **Transports** for the in-map transit estimate.

The same layers appear on each listing’s **Localisation** map, including in
fullscreen. When Jinka supplies a listing point, open **Transports → Estimer
les trajets** to see travel times from that point.

Under **Présélection des annonces**, set a maximum price, a minimum floor area,
and maximum travel times. Blank fields skip that filter. **Préfiltrer** checks
the geolocated listings in the current map view. A listing with missing data
for an active filter stays under **À vérifier** unless another criterion rules
it out. The script reads floor area from loaded listing data. Jinka’s own
**Surface minimum** search filter also covers listings whose cards have not
loaded. **Copier la shortlist** copies the matches and listings to check as
JSON, with floor areas, links and descriptions when available. Paste it into an
agent to rank the candidates.

## LinkedIn

### [`linkedin/compose.user.js`](../userscripts/linkedin/compose.user.js)

Makes LinkedIn's **Start a post** dialog fill the window; hides the
**Proofread** (Premium) button; adds **B**, **I** and **S** buttons (and
**Cmd/Ctrl+B**, **Cmd/Ctrl+I**, **Cmd/Ctrl+Shift+X**, which also work in
comments) that toggle bold, italic or strikethrough on the selection with
Unicode letters and marks, as posts are plain text, leaving out **B** when
LinkedIn's composer already has its own bold button; shows
attached images as a row of thumbnails at the bottom; and counts the words and
characters of the post against the 3,000 characters limit. Unicode bold,
italic and struck-through letters are poorly read by screen readers and are
not found by LinkedIn's search.

### [`linkedin/declutter.user.js`](../userscripts/linkedin/declutter.user.js)

Hides LinkedIn's Jobs, For Business and Premium upsells, the footer links, the
ad library card of company pages, the right rail and "Recommended for you"
cards; widens the feed and single posts, and lays out the posts of company and
profile pages like the feed; moves the post composer under **Saved items**;
shows post images beside the text with an expand button; adds panel buttons at
the page edges that fold away the left column of the feed and the side column
of company and profile pages (**People also viewed**, …; folded by default),
remembering their state; removes **Show translation** on French and English
posts; pauses off-screen videos; and, since LinkedIn keeps every loaded post in
memory, stops the feed after 50 posts with a **Load a fresh feed** button.

Settings: `FRESH_FEED_AFTER`.

### [`linkedin/keyboard.user.js`](../userscripts/linkedin/keyboard.user.js)

Drives LinkedIn from the keyboard:

| Key | Action |
| --- | --- |
| **j** / **k** (or **↓** / **↑**) | move to the next / previous post (outlined) |
| **l** | like it; held, show a reaction picker (**t y u i o p** for Like, Celebrate, Support, Love, Insightful and Funny; **l** or **Esc** cancels) |
| **c** | open its comment box |
| **r** | repost it with your thoughts (in the composer) |
| **s** | copy its link |
| **o** | open it |
| **e** | expand or collapse its text |
| **←** / **→** | browse its images or document pages |
| **Space** / **m** | play or pause its video / mute or unmute it |
| **p** | start a post |
| **t** / **b** | go to the top / bottom of the page |
| **h** / **u** | open the feed / your profile |
| **Cmd/Ctrl+U** | in a post or comment being written, add an image |
| **Esc** | leave a comment box |
| **?** | list the shortcuts |

## Reddit

### [`reddit/declutter.user.js`](../userscripts/reddit/declutter.user.js)

Hides Reddit's sign-up panel on the left (shown logged out; the navigation
shown logged in stays), the right column (related posts, community card, footer
links), ads, the feed of other posts under the comments and Google's sign-in
pop-up, giving their room to the main column; on a post's own page, it shows
the whole text without **Read more**. Each part has a setting at the top of the
script.

## SeLoger

### [`seloger/rail-map.user.js`](../userscripts/seloger/rail-map.user.js)

Adds a **Trains** control below the top-left tools on the results map at `/classified-map`. The layers
show TGV and other high-speed services, Intercités and OUIGO Train Classique,
and TER services with stops in more than one region. Lines connect consecutive
stations schematically. Select a departure and arrival station to highlight
them and see the fastest scheduled direct journey and departure count by
service for the day shown in the panel.

The userscript manager loads [`rail-data.json`](../userscripts/seloger/rail-data.json)
at installation from the HTTPS commit URL in `@resource`. This works for scripts
installed from GitHub or imported into Greasy Fork. The data covers one sample day from the
[SNCF GTFS feed](https://transport.data.gouv.fr/datasets/horaires-sncf). It uses
[IGN/Etalab region contours](https://www.data.gouv.fr/datasets/contours-administratifs)
to classify TER services. Coverage follows the SNCF feed and the selected
day. Journey times are station to station and the panel shows the source date.

To refresh the snapshot, download the GTFS ZIP and a regions GeoJSON such as
[`regions-50m.geojson`](https://etalab-datasets.geo.data.gouv.fr/contours-administratifs/2026/geojson/regions-50m.geojson).
Choose a representative weekday covered by the feed, then regenerate the
timetable and push the data commit. Point `@resource` at that commit's raw
JSON URL and increment the userscript version so installed copies pick up the
new data. The generator needs Node.js 22.18 or later and the development
dependencies installed with `npm ci`.

```bash
node userscripts/seloger/build-rail-data.mts sncf.zip regions-50m.geojson YYYY-MM-DD
```

## Slack

### [`slack/declutter.user.js`](../userscripts/slack/declutter.user.js)

Hides Slack's **Find a conversation** filter, the **Huddles**, **Later** and
**Directories** entries of the sidebar, and the **Help** button of the top bar,
closing the gaps they leave; it also folds image and file previews in messages
down to their file name.

### [`slack/fold-sidebar.user.js`](../userscripts/slack/fold-sidebar.user.js)

Adds a button left of the back/forward arrows of Slack's top bar that folds the
sidebar (workspace name, channels, direct messages…) so the conversation takes
the whole width; the last state is remembered.

### [`slack/upload-shortcut.user.js`](../userscripts/slack/upload-shortcut.user.js)

Makes **Cmd+U** (**Ctrl+U** off macOS) open the file picker of the message
composer being typed in (or of the open conversation), like **Upload from your
computer** in its **+** menu. It leaves the shortcut alone when the focus is in
another input, such as the search box.

Settings: `MODIFIER`.

## Twitch

### [`twitch/home-following.user.js`](../userscripts/twitch/home-following.user.js)

Replaces the Twitch home page (featured carousel, recommended streams and
categories) with the channels you follow: live ones as stream cards, busiest
first, the others as avatars, most recently live first. The carousel and
recommendations are not even fetched, so the carousel's live stream never
plays, and the side bar keeps only the followed channels. It also hides the
top bar's More options, Prime offers, Bits and Turbo buttons, and on channel
pages the Bits, upgrade and gift sub buttons, the goals, the goal and
leaderboard banner atop the chat and the Bits, points and bonus buttons under
it.

## X / Twitter

### [`twitter/nitter-redirect.user.js`](../userscripts/twitter/nitter-redirect.user.js)

Open a public post or profile on `x.com` or `twitter.com` to redirect directly
to the same path on `xitter.cf`. The script also handles mobile links, profile
media and replies tabs, and post links with `/i/status/` or `/i/web/status/`.
It preserves the link’s query string and fragment.

## YouTube

### [`youtube/comment-buttons.user.js`](../userscripts/youtube/comment-buttons.user.js)

Turns two text links of comments into icon buttons next to **Reply**, styled
like **Like**:

- **Translate to …** (in your language) becomes a 文A icon, highlighted while
  the comment shows its translation; clicking it again shows the original.
- **Read more** / **Show less** become the ↨ / ↥ icons of the LinkedIn
  declutter, shown only when the comment is too long for its 4 lines.

### [`youtube/fold-related.user.js`](../userscripts/youtube/fold-related.user.js)

Folds the right column of a YouTube video (filter chips and related videos) so
the video takes its space; a small round button on the right edge unfolds it,
and the last state is remembered. A panel opened on purpose (comments, transcript,
chat, an expanded playlist) keeps the column visible; the collapsed "Next:" bar
of a mix or playlist folds with it.

### [`youtube/home-subscriptions.user.js`](../userscripts/youtube/home-subscriptions.user.js)

Fills the empty YouTube home page (watch history off) with a grid of your
subscribed channels, read from the sidebar; channels with new videos come first
and carry a blue dot.

### [`youtube/keyboard.user.js`](../userscripts/youtube/keyboard.user.js)

Drives YouTube comments from the keyboard, with keys YouTube does not use: its
own shortcuts (Space, j, k, c, ., ?…) keep working as usual.

| Key | Action |
| --- | --- |
| **n** / **p** | move to the next / previous comment or reply (highlighted, skipping hidden replies); from the video, **n** scrolls down to the first comment |
| **r** | reply to it (opens and focuses the reply box) |
| **e** | show or hide its replies; on a reply, those of its thread |
| **g** | go to the top |
| **h** | open the home page |
| **Esc** | leave the reply box |
| **H** (Shift+h) | list these shortcuts and YouTube's own |

### [`youtube/pitch-monitor.user.js`](../userscripts/youtube/pitch-monitor.user.js)

Play a video on a desktop YouTube watch page. Click the **Pitch monitor**
waveform in the player controls, then **Video** to follow the music. If the
browser asks you to share audio, select the YouTube tab and enable tab audio.
Click **Voice** and allow microphone access to see what you sing. Use
headphones to keep the music out of the microphone.

The chart shows the last eight seconds. Amber bands mark the dominant pitch
in the video and the teal line follows your voice. The comparison includes
the octave and treats a difference of up to 20 cents as in tune. Instruments
can dominate the mix, and chords or noise can leave gaps.

Audio is analyzed locally. Click either input again to stop it. Closing the
panel or leaving the watch page stops both inputs.
