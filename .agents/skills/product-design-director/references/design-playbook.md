# Design research and product UI/UX playbook

Open this reference when gathering examples, auditing interfaces, or committing to a visual direction.

## Research matrix

Collect **3–6 truly comparable examples** for a substantial project. Choose examples across direct competitors, adjacent best-in-class products, and platform conventions. Don't spend a long time collecting references for a minor one-component fix.

For each verified reference capture:

| Field | Question |
| --- | --- |
| Name and link | Can another person open the same original source? |
| Product/platform | Is this a SaaS workspace, developer tool, mobile app, desktop client, landing page, or game? |
| Actual observation | Which screenshot/page/flow did you personally inspect? |
| Transferable pattern | How does it improve orientation, task speed, readability, feedback, or engagement? |
| Design decision | Adapt the *principle* to the current product; what should not be copied? |

Where the browser cannot load the product, mark the reference as **uninspected**; do not infer its appearance from metadata. Prefer inspecting more than just the home page: navigation, detail view, modal, settings, and action feedback tell more about real products.

Use official platform guidance when available: [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/), [Material Design 3](https://m3.material.io/), [WCAG 2.2](https://www.w3.org/TR/WCAG22/), and platform-specific documentation. Treat design-gallery images as inspiration, not proof of usability.

## UX evaluation lenses

1. **Task clarity:** Can the user tell what this screen is for in seconds? Is the highest-value action visible?
2. **Information architecture:** Is grouping based on user intent? Is the navigation stable, predictable, and discoverable?
3. **Visual hierarchy:** Does size, contrast, placement, whitespace, and typography match importance? No five simultaneous primary buttons.
4. **Cognitive load:** Reduce choices and repetition; reveal advanced functionality contextually; keep labels concrete.
5. **Feedback and state:** Clearly show loading, success, failure, selection, disabled, pending, and destructive states.
6. **Error prevention/recovery:** Show constraints early, provide actionable error messages, keep a recovery path and confirmation for destructive actions.
7. **Consistency:** Components with the same behavior should look and feel the same; use design tokens.
8. **Accessibility:** Contrast, focus indicators, keyboard order, touch target sizes, labels, zoom, motion preferences, and non-color state cues.
9. **Density:** Match to user expertise and screen size; not everything must be oversized and spacious.
10. **Real content:** Test wrapping, localization, long names, numbers, empty lists, and extreme data states.

Use heuristics as evaluation tools, not as a substitute for real usability testing.

## Different products deserve different UIs

- **Marketing/landing:** Establish offer, trust, narrative, scan path, and conversion, with deliberate type and imagery. Tasteful art direction can be more expressive.
- **SaaS/productivity:** Prioritize task speed, information density, predictable navigation, search, keyboard access, state clarity, and efficient forms. Avoid a huge landing-page hero inside the app.
- **Desktop:** Respect window resizing, dialogs, drag/drop when relevant, shortcuts, focus behavior, multitasking, OS patterns and platform integration. Test actual application windows.
- **Mobile:** One-thumb reach, safe areas, touch targets, short paths, interrupted sessions, compact content, native navigation and gestures. Test real phone aspect ratios, not just wide desktop screenshots.
- **Games:** Maintain gameplay visibility, a strong thematic visual language, compact HUD, readable stats, tactile state changes, tap target sizes, and a separation between persistent HUD and temporary panels.

## Direction brief (usually 5–10 lines)

Write for yourself or share with the user when valuable:

> **Audience:** Who uses this and under which conditions?  
> **Job:** Primary task and success signal.  
> **Personality:** One specific adjective pair (e.g. "precise and quietly premium").  
> **Signature:** One justified differentiating feature of layout, typography, or motion.  
> **Hierarchy:** Primary / secondary / advanced information.  
> **Tokens:** Typography, palette, density, spacing, radii, elevation.  
> **Motion:** Which state changes animate and why?  
> **Constraints:** Platform, a11y, performance, implementation.

Do not choose visual trends blindly. A unique accent, considered typography and disciplined composition often do more than four animation libraries and a saturated gradient.
