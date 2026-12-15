# RUDY desktop app plan

## Pages

- **Command** at `/rudy` opens from the existing OpenJarvis sidebar. Show report teams and member counts, org seats grouped by branch and department when available, mission status and step n of N with percent completed, and a usage strip for local tokens and premium calls.
- **Missions** lists mission history and lets the operator filter by status. A later detail view can pair playbook steps with events.
- **Reports** displays team goals, queue, usage and warnings from the structured report.
- **Status Board** shows watch freshness, the last observed snapshot and data availability.
- **General tent** uses T045 art in a second, always-on-top Tauri window after TK-004. It reflects mission activity with a static reduced-motion and offline pose.

## Data flow

Command fetches only from `http://127.0.0.1:8765`, immediately on entry and every 10 seconds while mounted. Mission summaries supply a zero-based completed-step count and the playbook length. Report data supplies teams and usage, with unknown usage displayed explicitly. The report GET builds a snapshot in memory. The existing report command still writes the vault note. TK-001 supplies an org response with a `seats` array containing branch and department. Until it ships, a 404 leaves the report roster visible.

Each feed tracks failure independently and retains its last successful snapshot. Fetches omit credentials, reject redirects and time out before the next poll. The main WebView uses browser fetch with the exact RUDY loopback origin listed in `connect-src`. Existing OpenJarvis connections still depend on the shared CSP rules. Native HTTP capabilities are unnecessary. The RUDY server grants cross-origin reads on the three exact GET paths for the packaged desktop origins and the local Vite origin. Existing Host and mutation checks stay in effect. TK-008 owns the broader CSP review.

## Packaging

Use the existing Tauri bundle and verify Windows first. Start the local RUDY service separately for this slice. Smoke-test the packaged WebView against the service, then repeat with the service stopped and restarted. Follow with macOS once Windows passes, checking the macOS WebView origin and later the widget window behavior.

## Next sprint

The Command overview is the initial implementation. TK-001 through TK-010 continue to cover their existing org, design, widget, test and review work. The following tickets cover the next build slices.

- **TK-011** (50 min) Render the mission history page with status filters
- **TK-012** (50 min) Render the structured RUDY Reports page
- **TK-013** (45 min) Render watch freshness on a RUDY Status Board page
- **TK-014** (45 min) Smoke-test RUDY Command in the Windows desktop bundle
- **TK-015** (50 min) Bind the General tent widget to local mission states
