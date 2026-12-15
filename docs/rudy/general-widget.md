# RUDY General companion widget

## Experience and art

The General stands inside a command tent anchored to a screen corner. On desktop the user can move the window from a dedicated drag handle, and the tent stays where they leave it. On phone the scene stays anchored in the foreground app. Soldiers enter from the left, hand a report to the General at the map table, and leave through the same entrance. Selecting the report opens readable details. Selecting the General by mouse, tap, Enter, or Space opens the composer, even while the General is outside.

Reuse the six Blender soldier PNGs in `C:/Users/Uoza/.openjarvis/rudy/studio/sprites` (`soldier-{queued,working,reviewing,waiting,blocked,done}.png`) for status poses and reference art. Package selected exports with the scene so Mac and phone have no Windows path dependency. Use the existing camera angle and lighting, a shared baseline and consistent foot anchors. Export transparent character frames and layered tent PNGs at 2× display size.

| New sprite | Use |
| --- | --- |
| Tent interior/back wall and foreground flap | Fixed background and doorway occlusion, with a map table for report drops |
| General idle | Seated or standing at the map table, with a still frame for reduced motion |
| General walk | Outbound and return using the same cycle facing opposite directions |
| General shoot | A single silent, stylized gun-firing pose outside the tent, with a brief illustrated puff and no strobe, visible target, injury, or impact |
| Soldier walk-in | Walk cycle from the entrance to the map table |
| Soldier drop | Brief paper handoff with a paper prop left on the table |
| Soldier walk-out | Reverse-facing walk cycle with the same foot anchors |

Production art can follow a prototype assembled from the existing poses and rough silhouettes. A missing animation asset falls back to its still pose and status text.

## Data and scene state

Use `GET http://127.0.0.1:8765/api/events?after=<id>` for cues and `GET /api/report` for the authoritative T044 team report. The event array contains ascending numeric `id`, `mission_id`, `ts` (Unix seconds), `kind`, `worker`, and decoded `detail`. The store caps each response at 500. The report returns structured teams, queue, backlog, duty, unassigned missions, usage, and Markdown. Read and show it on initial load, on command, and once per batch of material events. Render approved fields as text or sanitized Markdown. Avoid rendering raw event evidence, traces, and arbitrary payload HTML.

The visible client polls every 3 seconds with one request in flight per feed, backs off to 30 seconds on failure, and pauses when hidden. First launch and reconnect drain pages to the live edge silently, then refresh the snapshot. During steady polling, handle IDs once per feed session and discard animation cues older than 15 seconds. After a full page, keep fetching with the latest accepted cursor until a short page arrives, fold any burst into a single summary, and discard expired cues before playback. Track an in-memory cursor. If the saved-in-session cursor stops advancing while the report changes, or on a prolonged disconnect, re-bootstrap from zero without replaying history to recover from a replaced store. Show the last good in-memory report with its fetch time and a stale label on failure. With no snapshot, show “RUDY unavailable” and a retry control.

Scene states are independent of connectivity and the composer:

- Soldier lane: `idle → walk-in → drop → walk-out → idle`. Run one scene at a time. Keep at most three pending cues and combine additional arrivals into one count on the table. Update report data even when a visual cue is skipped.
- General lane: `tent-idle → walk-out → repair-cue → walk-back → tent-idle`. Finish any active handoff before leaving. Queue at most one pending repair cue globally, coalesce duplicate incident cues, and suppress cues that a newer terminal event supersedes before playback. The cue plays once per incident while fresh. A static status remains available after the General returns.
- A repair episode starts at the first eligible blocked or automatic retry event for a mission. Further retry and blocked events update that incident instead of replaying it. An operator retry request changes the label to “Retry queued” and permits a new episode if the next attempt fails. Clear the incident on `done` or `cancelled`. Ordinary `working` events alone do not establish that an issue is resolved. Scene transitions never trigger worker actions.
- Connection state is connecting, live, stale, or unavailable. Opening or closing the composer does not alter mission state. Backgrounding or enabling reduced motion clears pending and active clips and preserves the report and status labels.

| Observed event kind | Scene response |
| --- | --- |
| `queued`, `working` | Update status, with no courier for routine dispatch |
| `step_ok`, successful `verify`, `done` | Soldier drops a progress or completion report. Combine related events for the same mission within a poll batch |
| `blocked` | Set “Blocked” and queue the General cue for a fresh episode. The animation represents a response to a blocker without promising that a fix is underway |
| `retry` | Set “In repair” and queue the same cue for a fresh episode. The runner emits this event for automatic retries |
| `retry_requested`, `cancelled` | Update the label and suppress an obsolete pending repair cue for the mission |
| Failed `verify`, `runner_error`, unfamiliar kinds | Failed verification waits for the runner outcome. A runner error shows a generic status with refreshed data. Unknown kinds advance the cursor without a scene |

Respect system reduced motion and a persistent “Reduce motion” override. Show a static General and tent, a paper badge with the latest report count, and the text “Blocked,” “In repair,” or “Retry queued” as appropriate. Disable travel, animated poses, and the firing effect in this mode. Use a polite live region for grouped status updates and retain keyboard focus when a report arrives.

## Ask and report

The General opens the same composer for keyboard and touch. Trim input and match case-insensitive `report` with optional trailing sentence punctuation, including transcripts from dictation. Fetch T044’s report on demand and show the team summary with expandable mission steps, usage and unknown values. The selected report remains readable if polling fails. Other questions go through the existing OpenJarvis chat flow and its existing confirmation and provider rules. RUDY’s read endpoints provide context for the scene. Use a desktop chat handoff prefilled with the submitted text if embedding the chat flow exceeds the prototype budget. When using device dictation, record only after an explicit action and show the transcript for review before sending. Use OS keyboard dictation where the WebView lacks a suitable local speech capability. Text input is always available.

## Windows, macOS and phone

- **Desktop.** Prefer a secondary Tauri window in `frontend/src-tauri`, reusing the React scene and existing desktop chat. Start with a 320 × 240 logical-pixel frameless, always-on-top window with an explicit close control. Restore its position on launch, clamped to the available display, and open it without taking keyboard focus. Use an opaque background where transparency is unavailable. Verify Windows and macOS window behavior separately. Electron offers a fallback if a required platform capability fails in Tauri.
- **Phone.** Package the same scene as a responsive installable PWA with a manifest, icons, and a service worker for static shell assets only. The foreground scene supports reports and the composer. The iPhone’s Add to Home Screen web app is the first option. For a true iOS home-screen widget, a later native companion can use WidgetKit to show a timestamped summary on an OS-scheduled timeline and deep-link into the native companion’s report or ask view. The live animation and composer belong in the foreground experience. See [Apple’s Home Screen instructions](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios) and [WidgetKit](https://developer.apple.com/documentation/widgetkit/).
- **Phone access, subject to explicit user approval.** The phone’s loopback points to the phone. Keep RUDY bound to `127.0.0.1:8765` on its host and retain its Host, Origin and mutation guards. One future option is an authenticated HTTPS gateway reachable only on a private tailnet, restricted to the user's approved identities and devices. Serve the PWA and allowlisted report and projected event reads from that same origin, with an upstream loopback Host header. Deny other paths and methods, use no-store responses for data, and keep RUDY’s mutation token and UI page out of the gateway. Phone questions require a separately approved authenticated chat handoff or narrowly scoped chat integration that retains existing confirmation rules. Use fixtures for the phone prototype and show “Connection setup required” when no approved endpoint is available. Provisioning the gateway, enrolling devices, deploying native iOS code and enabling live remote chat are separate work.

For desktop, extend the existing `COMMAND_READS` CORS allowlist by exactly `/api/events` for the existing approved frontend origins, or use a narrow native read adapter. Retain the loopback Host guard and existing write authorization. Render only the small event-field projection described above in the widget. Never persist reports, raw events, chat transcripts or secrets in browser caches or the service worker.

## Build sequence

See [general-widget-tasks.json](general-widget-tasks.json). The five tasks deliver a prototype with live local desktop reads and a fixture-backed phone shell. Animated sprite production uses simple Blender cycles within the timebox, with static fallbacks if a clip needs another art pass.
