# ExamGuard V1 — Phase 1 Remediation Verification

**Date:** 2026-12-15  
**Status:** Remediation implemented; build and targeted browser checks passed.  
**Recommendation:** **GO for Phase 2 development**, with real-camera verification required before any operational use.

## Issues fixed

1. **Report provenance**
   - A Live Detector source is now recorded only after a frame callback from the connected detector has run.
   - Ending a Live Detector-mode session without processed frames records `detector-waiting`, not `live-detector`.
   - The summary identifies that state as **No detector data**, uses a caution badge, and explicitly says the session is not AI-verified.
   - Sample runs and sample reports retain their existing sample labels and notices.

2. **Session timing**
   - Sample and Live Detector modes now use the same accumulated elapsed-time counter.
   - Sample speed still accelerates the sample clock, while Live Detector mode advances in real-time seconds.
   - Switching modes no longer resets the counter to a separate simulation clock.

3. **Camera lifecycle**
   - Duplicate and concurrent camera requests are ignored.
   - Stopping or leaving a pending request invalidates it; a late-arriving stream is immediately stopped rather than attached.
   - Active tracks stop on explicit stop, reset, exam finish, provider unmount, and navigation away from monitoring.
   - Ended video tracks clear the stream, show a camera-disconnected message, and offer retry.
   - If the camera is unavailable while monitoring, the app returns to Camera Check.

4. **Responsive layout**
   - At narrow widths, Summary header actions use accessible icon-only buttons. Their visible labels remain at the `sm` breakpoint and above.
   - This fixes the horizontal overflow found at a 390px viewport.

5. **Development environment**
   - Vite is declared in `package.json` and present in the local dependency tree. Its `node_modules/.bin/vite` link resolves to the installed Vite executable.
   - `npm run dev -- --host 0.0.0.0` started Vite successfully during this remediation.
   - The earlier `vite: command not found` cause cannot be established retrospectively. The current dependency installation is functional; no package upgrades or lockfile changes were made.

## Files changed

- `src/types.ts`
- `src/lib/useCamera.ts`
- `src/lib/session.tsx`
- `src/App.tsx`
- `src/pages/CameraCheck.tsx`
- `src/pages/Monitor.tsx`
- `src/pages/Summary.tsx`
- `PHASE_1_VERIFICATION_REPORT.md`

`package.json` and `package-lock.json` were not changed.

## Commands executed and results

| Command | Result |
|---|---|
| `npm ls --depth=0` | Passed; dependencies resolved with no missing or invalid package errors. |
| `npm run` | Passed; confirmed `dev`, `build`, and `preview` scripts. No test or lint script is defined. |
| `npm run dev -- --host 0.0.0.0` | Passed; Vite 5.4.21 became ready at `http://localhost:5173/`. |
| `npm run build` | Passed after remediation; ran `tsc --noEmit` and `vite build`, producing the production bundle. |

No dependency install or upgrade was performed. No automated test suite was available to run.

## Browser checks executed

These were run in the integrated browser against the local Vite server.

| Check | Result |
|---|---|
| Welcome page render | Passed. A reload/render check captured no page errors or console errors. |
| Sample report and labeling | Passed; sample report badge, sample notice, summary figures, and timeline rendered. |
| Summary timeline filter | Passed; selecting “More than one face” showed the two matching sample events. |
| Browser back/forward | Passed; navigated from Summary to Welcome and forward to Summary. |
| Setup and consent flow | Passed for valid entered fields and all three consents. Invalid student-ID and exam selections displayed validation alerts. A fully empty-form case was not isolated because browser autofill interfered. |
| Camera check and monitor | Passed with a synthetic canvas-backed stream supplied by the test. This was not a physical camera test. |
| Camera disconnection handling | Passed in simulation by dispatching an `ended` event on the synthetic video track; the disconnected notice and retry control appeared and the track ended. |
| Monitor mode timing | Passed in simulation. Elapsed readings across Sample → Live Detector → Sample were 10s, 11s, and 21s; they did not move backward. |
| Browser navigation out of monitoring | Passed with the synthetic stream; going back to Camera Check left the video track in `ended` state. |
| End exam and provenance | Passed with no detector connected. The summary showed “No detector data,” stated “not AI-verified,” did not show a Live Detector badge, and the synthetic track was ended. |
| JSON report generation | Passed at the Blob-generation level. Intercepting the generated Blob produced valid JSON with the expected `detector-waiting` source and sanitized filename. A native browser file download was not confirmed; the automation download-event wait timed out. |
| Print action | Passed at the UI level; the print button called `window.print` once, and print media hid the header and footer. Physical printer output was not tested. |
| Responsive Summary layout | Passed at 390px, 768px, and 1280px after the fix; no horizontal document overflow was measured at those widths. |

## Tests not performed

- No real camera was opened. Permission prompts, physical preview, denied permission, missing device, and a camera busy in another application were not tested.
- Track cleanup and disconnection behavior were exercised with a synthetic stream, not hardware.
- Native JSON download completion and physical printing were not verified.
- The full application was not tested across multiple browser engines.
- No unit/integration test or lint suite is configured in the project.
- Browser console capture covered the Welcome-page reload/render check, not every interaction.

## Remaining risks

- Real-camera behavior and browser-specific permission/error mappings still require manual verification on supported devices.
- V1 has no connected detector. Live Detector mode correctly remains unverified until a detector processes frames; no AI functionality was added.
- Downloaded JSON reports contain candidate details and session flags. Users must protect any downloaded report; the app does not upload or persist it.
- The app loads Google Fonts from Google-hosted URLs. This is unrelated to camera frames or student fields, but it does make font loading a third-party network request.
- Mobile overflow was checked on the Summary page at the listed widths; all pages and intermediate viewport sizes were not exhaustively tested.

## GO / NO-GO

**GO for Phase 2 development.** The provenance gate now prevents a waiting-for-detector session from appearing AI-verified, timing remains monotonic during tested mode changes, and synthetic-stream lifecycle checks passed.

This is **not approval for operational exam use**. Validate real camera permissions, device failure cases, and native report download behavior before relying on ExamGuard with students.
