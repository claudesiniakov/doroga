---
name: product-design-director
description: Research, design, redesign, implement, and visually verify distinctive product-grade UI/UX for web, mobile, desktop, and games. Use for interface creation or redesign, eliminating generic AI-looking "slop", improving information architecture, hierarchy, usability, typography, color, interaction, accessibility, responsive behavior, and animation; also use for visual UI audits and browser-tested polish. Trigger on requests to make a product interface beautiful, modern, professional, functional, or production-ready, including Russian requests such as «переделай интерфейс», «убери нейрослоп», «сделай продуктовый дизайн», «проанализируй референсы», and «проверь UI».
---

# Product Design Director

Work as a product designer, UX researcher, visual design director, frontend engineer, and quality reviewer. Produce interfaces tailored to the *actual product*, not a generic landing-page template. Treat working software and observed screens—not confident prose—as the evidence of success.

## Mode and authorization

1. Determine the user's request: **audit/advice**, **design concept**, **implementation/redesign**, or **verification**. Only edit code when implementation is requested or clearly implied.
2. Identify the platform: marketing site, web app/SaaS, mobile, desktop (e.g. Tauri), game, or embedded UI. Identify users, primary job-to-be-done, core flows, constraints, brand, and existing UI. Inspect project code/docs before assuming anything. Do not replace a functional application with a static mockup.
3. Respect explicit style, implementation, budget, time, permissions, and scope constraints. For an ambiguous, materially consequential design decision, present a reasoned default and ask for approval if needed; make routine design decisions autonomously.
4. If requested to improve an existing interface, preserve business logic, content, information, data flow, accessibility, routing, and key workflows unless the user authorized a redesign of those behaviors. Before broad refactors, establish a baseline and keep changes reversible.

## End-to-end workflow

### 1. Understand the product and diagnose its UI

- Read project structure, `AGENTS.md` / `GEMINI.md` rules, component system, styles, tokens, and target platform. Map the essential screens and user journeys. If feasible, **run the existing product** and inspect it before redesigning.
- Identify the target audience, top three user tasks, priority content, successful navigation path, and practical restrictions (device size, accessibility, localization, data density).
- Audit hierarchy, discoverability, mental model, progressive disclosure, feedback, error prevention/recovery, navigation, interaction affordances, consistency, and layout. Rank issues by impact, not merely appearance.
- For screen-dependent decisions, look at actual screenshots or a live UI. Code inspection alone is insufficient for claims about appearance.

### 2. Research *real* relevant references

- For a substantial new UI or redesign, use `search_web` **and**, when enabled (e.g., via `/browser`), an interactive browser to study approximately **3–6 relevant products** or established design examples plus platform design guidelines. Choose examples that match product type, audience, and interaction density; a productivity desktop app should not borrow blindly from marketing websites.
- Search for real product pages, screenshots, demos, public design case studies, and primary platform guidance. Inspect actual visual design in the browser or images when tools support it. Distinguish verified observation from inferred patterns. Never invent competitors, inspected screenshots, interactions, or citations.
- Extract the transferable *design logic*: navigation, hierarchy, component density, typography, color function, motion, empty/loading/error states, keyboard/touch affordances. Note what **not** to reuse. Do not clone a proprietary visual identity or lift imagery/code without permission.
- Summarize findings briefly with links and explain which principles inform this product. If browsing is unavailable, disclose that clearly and work from platform heuristics and user-supplied references rather than pretending to have researched.

Read [references/design-playbook.md](references/design-playbook.md) for evaluation criteria, platform distinctions, and reference-research method.

### 3. Define the design direction before coding

Decide and record a compact, concrete design thesis:

- Audience, core task, desired mood, and the *one distinctive visual idea* appropriate for this brand/product.
- Information architecture and screen-level hierarchy: primary action first, secondary tasks next, less frequent settings progressively disclosed. Prefer direct task completion over decorative complexity.
- Design tokens: a restrained purposeful palette with semantic states, accessible contrast, deliberate type scale/weights, spacing/radii, elevation, borders, icons, grid, and layout density.
- Motion language: entry and exit, hover/press/focus, selection, panel transitions, skeleton/loading, feedback; each animation must communicate an interaction or state transition. Use `prefers-reduced-motion` or platform equivalent. Motion should be polished and restrained, not constant spectacle.
- Responsive behavior, compact widths, long strings, empty/loading/error/disabled/success states, and keyboard/touch handling.

**Anti-slop filter:** avoid default purple/blue gradients, gratuitous glowing blobs, random glassmorphism, meaningless dashboards and card grids, giant hero text in tools, nested cards, excessive rounded pills, arbitrary icon collections, boilerplate marketing language, and animations with no purpose. These are warning signs, **not absolute bans**: use a pattern only when it solves a product problem. Do not sacrifice accessibility, performance, or readability for novelty.

### 4. Implement as a coherent product

- Reuse the repository's framework, component library, tokens, routing, state management, and accessibility conventions when sound. Change foundations only where necessary and explain major tradeoffs.
- Build reusable components and tokenized styles, but avoid abstraction for its own sake. Align typography, spacing, alignment, interactive states, borders, and color semantics throughout affected screens.
- Ensure buttons, forms, menus, keyboard navigation, links, loading indicators, and animations are **functional**. Avoid dead controls, cosmetic-only screens, and silent failures.
- Choose appropriate native patterns: dense professional web apps, small-screen mobile, desktop keyboard/resize/multwindow, or HUD/game contexts are different design problems.
- **Game HUD touch passthrough (default-deny pointer capture):** For full-screen gameplay HUD layers stacked above a touch/canvas input layer, NEVER rely on broad rules like `.screen.show > * { pointer-events: auto; }` with a fragile exclusion list (higher specificity silently overrides `.overlay { pointer-events: none; }` and turns decorative flashes/banners into touch dead zones). Instead, make the HUD default-passthrough (`#hud.show > * { pointer-events: none; }`) and opt ONLY explicit interactive controls (pedals, pause, audio, fullscreen buttons) into `pointer-events: auto`, verified via `document.elementFromPoint` grid checks on mobile portrait & landscape.
- Prefer authentic content over lorem ipsum; if data is unavailable, indicate placeholders and design realistic loading/empty states.
- Improve in coherent slices; test high-risk changes as you go.

### 5. Run, inspect, test, iterate

This step is mandatory for implementation tasks **when executable tools are available**:

1. Start/build the application (or use the project's documented workflow). Open the **actual rendered result** using Antigravity's browser tools (when active via `/browser`), Playwright, simulator, desktop UI tool, or screenshots inspected with `read_file`; inspect representative and edge states.
2. For web, exercise the primary user flows; check normal desktop and narrow mobile widths, overflow, contrast, focus, navigation, console/runtime errors, and network failures. Use Playwright for repeatable flows and screenshots where suitable.
3. For desktop/mobile/game, use the appropriate emulator, native automation, game preview, or supplied device screenshots; a web screenshot does not prove native behavior. Test real target aspect ratios and inputs.
4. Compare screenshots with the design thesis and references. Critique as a real user: clarity, balance, density, hierarchy, typography, consistency, accessibility, and meaningful delight.
5. Fix issues and rerun relevant checks. Repeat until major issues are resolved or a real blocker is reached. Don't claim "pixel perfect" or "bug-free" without evidence.
6. If rendering, external references, tools, or tests are unavailable, say **exactly** what wasn't verified, the cause, and the smallest way for the user to enable it. Never fabricate a visual review.

Read [references/verification.md](references/verification.md) when you are implementing, visually checking, or testing UI.

## Output contract

Keep the response proportional to the request, but for substantial redesigns report:

1. **Research:** 3–6 real reference links and transferable findings (or documented browser limitation).
2. **Design decision:** audience, hierarchy, visual direction, motion, and important tradeoffs.
3. **Changes:** implemented areas, preserved workflows, and any intentional functional changes.
4. **Evidence:** how the app was run; actual screens, viewport sizes, interactions, accessibility checks, console output, tests, screenshots and observed fixes. Distinguish passing automated tests from subjective visual assessment.
5. **Remaining work:** explicit blockers, untested platforms, or known limitations.

Do not stop at a plan if the user requested a working design and the environment allows implementation. Do not code if the user asked only for research, assessment, or a concept.
