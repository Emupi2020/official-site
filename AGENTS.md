# Request site UI

Before changing UI under `request/`, read [UI-RULES.md](request/UI-RULES.md) and find the existing component for the same interaction. Reuse its shared markup and styles. For popups, use `listener-dialog` and compare the open dialog with the logout confirmation at a mobile viewport before publishing.


# Official site design and release notes

- Preserve the home hero (video, title, copy, primary controls and first-view layout) unless the owner explicitly requests a change. Keep the Apple-inspired visual language and device light/dark preference.
- The official site is for existing fans, not primarily a social link funnel. Preserve Singing, Shorts, Game and Visual as distinct chapters; preserve Classic as an archive, and keep P's Program understated and focused on gratitude rather than gift solicitation.
- Prototype structural changes in `preview/` before promoting them. Do not change the live home page until the owner approves the prototype. The preview is publicly reachable, not private; never put unpublished private material in it.
- For significant user-facing production releases (redesigns, new features, substantial content or program changes), add a short Japanese announcement to the production activity feed in the same release commit once that feed exists. Do not announce unreleased prototypes as live. Routine visual tweaks, bug fixes, and internal refactoring generally do not need announcements. Do not invent social posts or silently publish unverified claims.
- Prefer automatic, verified activity sources where feasible; avoid a manual blog workflow. Preserve legacy deep links and test mobile and desktop navigation, accessibility, and media fallback before publishing.
- Avoid AI-generated-looking UI copy: no decorative English eyebrows, redundant subtitles, vague slogans, or unnecessary promotional language. Use direct, functional labels and concise factual descriptions; preserve existing hero copy and substantive owner-authored messages. Convey identity through typography, imagery, layout and interaction rather than added slogans.
- When simplifying UI copy, reflow the affected layout as well: review spacing, heading hierarchy, image proportions, and control alignment at mobile and desktop widths. Avoid leaving empty space or decorative containers without a functional reason.
