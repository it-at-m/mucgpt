---
name: MUCGPT
description: A modern municipal AI assistant platform centered on reusable workflow-specific assistants.
register: product
---

# MUCGPT Design System

This document is the source of truth for MUCGPT product design principles, visual semantics, interaction principles, and reusable product patterns. It defines the intended visual language and the contract between Fluent UI and MUCGPT-specific styling.

Technical theme architecture and the active token inventory are documented in [the frontend theme-token reference](mucgpt-frontend/docs/theme-tokens.md). The implementation files in `mucgpt-frontend/src/ui/theme/` remain authoritative for active token values. These documents complement this one; they must not become competing sources of truth.

MUCGPT uses Fluent UI as its component foundation. The design system extends Fluent only where the product needs a distinct semantic concept.

## 1. Product direction

### Creative north star: The Municipal Assistant Workbench

MUCGPT should feel like a precise, modern workbench for municipal AI work. It is not a decorative AI demo, a generic chatbot, or a heavy administration console. The interface helps employees find, understand, create, and use assistants with confidence.

The product has two visible layers:

- **Assistants are reusable work objects.** They carry purpose, ownership, scope, instructions, tools, and trust signals.
- **Chat is the execution surface.** It is where work happens, but it must preserve the context of the active assistant.

The interface should feel calm, capable, approachable, and current. It should reduce uncertainty for first-time AI users while giving experienced users sufficient speed, detail, and control.

### Design principles

1. **Assistants are the product.** Discovery, creation, configuration, sharing, and reuse receive more design emphasis than generic chat chrome.
2. **Clarity before novelty.** Users should understand the next action without reading long explanations.
3. **Confidence through transparency.** Show purpose, ownership, visibility, tools, and relevant configuration before asking users to rely on an assistant.
4. **Workflow before model mechanics.** Describe the user's work before exposing technical AI terminology.
5. **Progressive detail.** Show the useful summary first and reveal prompts, tools, examples, and advanced settings when needed.
6. **Human in the loop.** MUCGPT helps people think, write, inspect, and decide. It must not imply unrestricted autonomous execution.
7. **Earned density.** Dense screens are acceptable when the task requires them, but density must be structured through hierarchy and grouping.
8. **Municipal clarity, modern quality.** The product should feel dependable and accessible without looking bureaucratic or dated.
9. **Open-source adaptability.** Core patterns and language should work beyond a single deployment or organization.

### Visual character

- Restrained civic blue on cool, tinted neutral surfaces.
- Flat by default, with elevation reserved for interaction and overlays.
- Familiar product controls with a consistent Fluent vocabulary.
- Quiet distinctiveness through assistant objects, trust metadata, and workflow language rather than decorative AI imagery.
- Light and dark themes with equivalent hierarchy and behavior.

Avoid ornamental gradients, glassmorphism, decorative blue backgrounds, excessive shadows, novelty controls, and visual effects that compete with the task.

## 2. System architecture

### Fluent first

Use Fluent UI components and their public APIs whenever they can express the intended interface.

Apply styling in this order:

```text
Fluent component props and appearances
-> Fluent theme tokens
-> MUCGPT product pattern or app token
-> local CSS
```

Local CSS must not duplicate behavior already provided by Fluent.

### Theme files

The theme layer has distinct responsibilities:

- `palette.ts` owns reusable color primitives.
- `fluentTheme.ts` maps those primitives to Fluent semantic tokens and applies MUCGPT-wide Fluent theme decisions, including shape and typography behavior.
- `appTokens.ts` owns the small set of stable MUCGPT product semantics Fluent cannot express; these are exposed as `--app-*` variables.

Components and feature CSS consume Fluent semantic tokens first, then documented `--app-*` tokens. They do not consume palette primitives or introduce raw color values. A reusable color family belongs in `palette.ts`; an isolated, stable product semantic without a Fluent equivalent belongs in `appTokens.ts`. Do not add an app token for a value Fluent already models.

For the active inventory, runtime flow, and implementation details, consult [the frontend theme-token reference](mucgpt-frontend/docs/theme-tokens.md).

### Styling decision guide

Before adding styling, ask:

```text
Can Fluent express this through a component prop, slot, or appearance?
    -> use Fluent

Can the Fluent theme express this globally with an existing semantic token?
    -> use the theme token

Is this a stable and repeated MUCGPT product semantic?
    -> use or define a documented MUCGPT pattern or app token

Is local CSS genuinely necessary?
    -> use it only for the local requirement
```

Local CSS is the last option. It must not recreate standard Fluent behavior or introduce a local exception to a reusable product rule.

## 3. Color

### Color strategy

MUCGPT uses a restrained color strategy. Neutral surfaces carry the interface. Blue earns attention and is reserved for:

- primary actions;
- links;
- focus;
- selected and active states;
- assistant identity;
- high-value product state.

Blue is not a decorative background motif.

### Brand roles

The active brand palette is defined in the theme layer. Its semantic roles are primary actions, links, focus, selected states, and assistant identity. Consult [the frontend theme-token reference](mucgpt-frontend/docs/theme-tokens.md) for active values and mappings.

Standard primary actions use Fluent appearances:

```tsx
<Button appearance="primary" />
```

Do not manually redefine standard button colors or interaction states.

### Neutral surface hierarchy

Use the Fluent neutral backgrounds as one shared hierarchy in both themes:

| Token                        | Product role                                         |
| ---------------------------- | ---------------------------------------------------- |
| `colorNeutralBackground3`    | Deepest application surface and page canvas          |
| `colorNeutralBackground2`    | Navigation, grouped controls, and secondary surfaces |
| `colorNeutralBackground1`    | Raised content surface and generic card level        |
| `colorNeutralCardBackground` | Fluent card surface                                  |

Do not add a separate generic surface or card palette. Add an app token only when a surface has a stable MUCGPT-specific meaning.

### Semantic states

Success, warning, danger, and information colors communicate status, validation, and operational feedback. They are not decorative palette colors.

Feature code uses semantic state tokens such as:

```css
var(--colorStatusSuccessForeground1)
var(--colorStatusWarningForeground1)
var(--colorStatusDangerForeground1)
```

Fluent does not provide an equivalent `colorStatusInfo*` family. The documented information extension is exposed through the relevant `--app-status-info-*` token.

### Borders and contrast

Use semantic stroke tokens according to purpose:

- `colorNeutralStroke2` or `colorNeutralStroke3` for decorative separators that are not required to identify a control.
- `colorNeutralStroke1` for standard structural borders when it provides sufficient distinction in context.
- `colorNeutralStrokeAccessible` when a boundary is necessary to identify or operate an interactive component.
- `colorBrandStroke1` for selected or active borders.
- Fluent status border tokens for semantic states.

Do not assume that every neutral stroke token meets the WCAG 3:1 non-text contrast requirement on every surface. Test the actual foreground and adjacent background combination whenever the boundary communicates interaction, selection, focus, or status.

Status and selection must never rely on color alone. Pair color with text, an icon, border weight, shape, or an accessible state.

## 4. Typography

MUCGPT uses Fluent typography as its product UI system. The type should feel native, readable, and efficient in Windows-first municipal workplaces.

### Font families

- **Application UI:** Fluent `fontFamilyBase`.
- **Brand wordmark:** Montserrat 700.
- **Code and technical content:** Fluent `fontFamilyMonospace`.

Montserrat is reserved for MUCGPT branding. Do not introduce additional font families without an explicit design-system decision.

### Hierarchy

- **Display:** Exceptional first-screen product headings only.
- **Page title:** `Title1` or `Title2`, selected according to page hierarchy.
- **Section title:** Fluent title/subtitle role or its corresponding typography tokens.
- **Body:** Descriptions, guidance, responses, and explanatory content.
- **Label:** Forms, settings, metadata, and compact controls.
- **Caption:** Badges, secondary metadata, timestamps, and supporting status text.

Prefer Fluent components such as `Title1`, `Title2`, `Title3`, `Subtitle1`, `Body1`, `Body2`, `Caption1`, and `Text`, or their underlying typography tokens.

Do not use arbitrary `font-size`, `line-height`, or `font-weight` values when a Fluent role fits. Long-form explanatory or reading-oriented text should generally stay within a comfortable measure of roughly 65 to 75 characters per line. Do not impose that constraint on UI labels, forms, metadata, chat surfaces, or data-dense screens.

User font scaling is applied centrally by `createScaledTypographyTheme`. Feature typography must use the scaled Fluent tokens so this setting remains effective.

### Product language

Labels describe the user's job outcome before technical model mechanics. Prefer “How should the assistant respond?” over “System prompt” where context permits.

Copy should be concise but not cryptic. Users need enough context to understand what will happen and whether an assistant is appropriate for their task.

## 5. Spacing, shape, and elevation

### Spacing

Use Fluent spacing tokens for component spacing and common layout rhythm.

Dedicated values are appropriate for structural dimensions such as readable widths, responsive breakpoints, navigation width, drawer width, and page gutters. Repeated structural values should become named layout semantics.

### Radius

MUCGPT customizes the Fluent radius scale globally. Standard Fluent components inherit that scale; do not override Button, Input, Dialog, or similar component radii locally without a product-specific reason. See [the frontend theme-token reference](mucgpt-frontend/docs/theme-tokens.md) for active values.

Product geometry that Fluent cannot represent may use documented app tokens. The chat bubble uses its dedicated tokens to preserve the distinct body and tail geometry.

### Elevation

Static surfaces are flat. Separate cards, panels, sections, and configuration rows through background, border, spacing, and radius.

Use Fluent shadows only when elevation communicates behavior:

- low lift for a hovered or dragged work object;
- overlay lift for menus, popovers, dialogs, and drawers;
- floating controls that genuinely sit above content.

Do not add custom shadows when a Fluent shadow token is sufficient.

## 6. Layout and responsive behavior

MUCGPT uses predictable product layouts: persistent navigation, clear page headers, assistant grids or lists, split workspaces, tabs, drawers, and inline editors.

### App shell

- Desktop uses a persistent left navigation rail.
- Collapsed navigation preserves recognizable icons and accessible tooltips.
- Mobile uses an overlay drawer with the same vocabulary and information architecture.
- Navigation supports clear orientation without becoming the visual center.
- Page content uses a readable maximum width where the task does not require a full-width workspace.

### Responsive composition

Responsive behavior is structural. Collapse navigation, adapt grids, stack control groups, and change drawer behavior at deliberate breakpoints. Do not use fluid display typography as a substitute for responsive composition.

Grids respond to available content width: cards retain a useful readable minimum width, columns reduce when the content area becomes too narrow, and drawers or other layout constraints count alongside viewport width.

Touch targets, focus order, labels, and functionality must remain equivalent across layouts.

## 7. Core product patterns

### Assistant discovery page

The discovery page leads users from a work need to an appropriate assistant.

- The page header uses a clear title, a concise purpose statement, a primary create action, and a lower-emphasis import action.
- Search spans the available content width and uses a grouped neutral surface.
- “My assistants” and community discovery are separate, clearly titled sections.
- Ownership filters use a Fluent `TabList` because they switch between mutually exclusive views of the same collection.
- Sorting uses Fluent `Dropdown` controls.
- Empty states offer concrete next actions instead of merely reporting that no content exists.
- Loading collections use card-shaped skeletons to preserve layout and reduce movement.

### Assistant cards

Assistant cards are a signature MUCGPT product object. They are appropriate in discovery surfaces because each card represents a reusable workflow rather than generic content.

Each card makes the following scannable:

- name and concise purpose;
- owner or source;
- visibility or sharing scope;
- relevant compliance or lifecycle state;
- tool or capability indicators where useful;
- popularity or usage metadata where useful;
- selected state when a related details surface is open.

Card anatomy follows a consistent hierarchy:

1. Title and compact status badges.
2. A short description, normally clamped to two lines in a grid.
3. A footer containing owner/source metadata and visibility or subscriber information.

Cards are flat at rest with a full border. Hover may subtly lift and strengthen the border or title color. Selected cards use a full selected border, never a colored side stripe. Focus styling must remain at least as prominent as hover and selection.

Interactive cards must expose their action and current state semantically, not only through click handlers or color. Nested actions such as owner contact links must remain independently operable and must not accidentally trigger the card action.

### Trust and status badges

Badges communicate compact metadata such as private/shared scope, local state, compliance status, publication state, or assistant identity.

- Neutral metadata uses a neutral tinted badge.
- Success, warning, and danger use Fluent tint appearances backed by the MUCGPT status mappings.
- Status badges may use stronger type weight than neutral metadata.
- Blue is reserved for selection or assistant identity, not generic metadata.
- Badge text must remain understandable without relying on color.

### Assistant workspace

Assistant use must preserve context. Users should always understand which assistant is active and what it is configured to do.

Good workspace patterns include:

- assistant header with title, scope, owner, and primary action;
- stable chat composer at the bottom or within the local work surface;
- optional disclosure or side panel for tools, examples, models, and configuration details;
- visible distinction between private, shared, and broadly visible assistants.

### Chat composer

The composer is a work control, not decorative chatbot chrome.

- The text field grows line by line up to a maximum height and then scrolls.
- Action bar controls share one size and the default Fluent shape. Send uses the `primary` appearance and is disabled while the input is empty. The transcription microphone matches the composition controls (quiet, regular mic icon) and switches to the send button's `primary` look (brand box, white icon) only while transcription runs — the box color alone signals the active state. In the setup state it recedes with a muted mic icon on a reduced-contrast neutral foreground that stays legible (the icon is the button's only visual cue).
- Focus is shown by a stronger neutral stroke on the composer border, and keyboard operation is complete: Enter sends, Shift+Enter adds a line.

### Assistant configuration

Configuration favors sectioned pages, inline editing, and progressive disclosure over large modal flows.

- Organize role, behavior, tools, examples, sharing, and model settings into understandable sections.
- Lead with plain-language labels and provide technical details as secondary information.
- Provide preview or test affordances where users need to validate behavior.
- Distinguish draft, saved, changed, shared, disabled, and error states.
- Use reorder controls only where order changes behavior.

Assistant configuration surfaces use the documented `--app-assistant-config-*` tokens because their states are stable MUCGPT product semantics without direct Fluent equivalents.

### Announcements

Operators can inform all users about news or problems. The kind decides the placement:

- **Info** (news such as a new model) appears above the greeting of an empty chat. It uses the neutral surface and border of the composer, is only as wide as its text, and never appears in a running chat.
- **Warning** (maintenance or outages) appears as a full-width bar above the whole app, left-aligned, and moves the page down instead of covering it.
- Both show at most three lines and offer a toggle for longer text. They never stack in the same place.

Page elements with `position: fixed` are positioned within the app shell below the warning bar. Full-height page layouts use `height: 100%` instead of viewport units.

### Empty states

Empty states help users start. They should contain a concise explanation and the smallest useful set of actions, for example:

- create an assistant;
- import an assistant;
- discover shared assistants;
- reset a search;
- test the current assistant.

Avoid generic “nothing here” messages and long product explanations.

## 8. Components and CSS

### Fluent components

Use Fluent components directly whenever possible, including `Button`, `Input`, `Textarea`, `SearchBox`, `Dropdown`, `TabList`, `Dialog`, `Menu`, `Card`, `Badge`, and `Tooltip`.

Do not wrap Fluent components merely to rename them or apply one-off feature styling. A shared primitive wrapper is justified when MUCGPT needs consistent application-wide semantics or behavior that Fluent's public API and theme cannot express cleanly. Product-level reusable components such as `PageHeader`, `AssistantCard`, `EmptyState`, and `Toolbar` are valid abstractions. Do not create wrappers around every Fluent component.

Every interactive component needs the states relevant to its behavior: default, hover, focus, active, selected, disabled, loading, and error.

### CSS modules

Use CSS Modules for:

- layout and responsive composition;
- grid and flex behavior;
- documented product-specific visuals;
- geometry Fluent cannot express;
- complex application states that cannot be represented through public Fluent APIs.

CSS should not redefine standard Fluent button colors, standard typography, standard radii, focus behavior, or generic disabled states.

Avoid:

- `!important`;
- `.fui-*` selectors;
- private Fluent custom properties or data attributes;
- raw color literals in feature code;
- arbitrary typography and radii;
- `transition: all`;
- unnecessary absolute positioning.

Never depend on undocumented Fluent DOM structure when a public component prop, slot, appearance, or theme token is available.

## 9. Motion

Motion explains state changes and spatial relationships. It is not decoration.

- Prefer Fluent motion duration and easing tokens.
- Do not introduce arbitrary per-component duration or easing values. When MUCGPT needs reusable behavior Fluent does not represent, define a shared semantic rather than repeating raw values.
- Prefer transform and opacity over expensive layout transitions where appropriate.
- Never use `transition: all`.
- Respect `prefers-reduced-motion` for every non-essential transition and animation.
- Use motion to communicate state or spatial relationships, not decoration.
- Do not orchestrate page-load animation sequences.
- In-progress agent activity (thinking, running tools) is shown as status text with a slow back-and-forth shimmer in `--app-progress-highlight`, not with spinners or animated dots. The shimmer is the only motion on that line, stops once the step is done, and becomes static `colorNeutralForeground2` text under reduced motion.

## 10. Themes

Light and dark modes are equal product themes, not independent component variants.

- Both themes are created through the central Fluent theme.
- Components consume Fluent tokens or documented app tokens.
- App tokens define light and dark behavior where required.
- Components must not read `prefers-color-scheme` or `localStorage` independently.
- Theme switching must preserve hierarchy, semantic meaning, contrast, and component state.

## 11. Accessibility and inclusion

MUCGPT targets WCAG 2.1 AA.

Required behavior:

- complete keyboard operation and logical focus order;
- visible focus indicators;
- correct native or ARIA semantics;
- accessible names for icon-only controls;
- sufficient text and non-text contrast in both themes;
- non-color indicators for state and selection;
- user font scaling without clipping or loss of content;
- reduced-motion support;
- predictable wrapping across desktop and mobile;
- loading and status feedback that is available to assistive technology.

Prefer Fluent components because they provide accessible behavior, but do not assume that composition remains accessible automatically. Interactive cards, nested actions, custom CSS, responsive reordering, and application-managed selection require explicit verification.

Accessibility is a product requirement, not a final polish step. MUCGPT serves people with different devices, reading preferences, abilities, and levels of confidence with AI.

## 12. Do and do not

### Do

- Make assistants visually and structurally primary.
- Show trust metadata where it affects confidence.
- Use work-oriented language before technical AI language.
- Prefer Fluent components and public APIs.
- Keep blue rare and meaningful.
- Use progressive disclosure for advanced configuration.
- Preserve equivalent behavior in light, dark, desktop, mobile, keyboard, and scaled-text contexts.
- Test the actual token combinations used by interactive elements.

### Do not

- Make MUCGPT resemble a dense enterprise administration console.
- Copy the visual identity of generic AI chat products.
- Make assistant configuration resemble raw prompt-file editing unless the user explicitly chooses an advanced mode.
- Hide tool usage, ownership, or assistant scope behind friendly chat UI.
- Use ornamental gradients, gradient text, decorative blue surfaces, or default glassmorphism.
- Add shadows to static surfaces.
- Use thick colored side borders on cards, callouts, lists, or alerts.
- Nest cards inside cards.
- Use a modal as the first solution when inline or progressive interaction is viable.
- Imply autonomous execution when human review is required.
