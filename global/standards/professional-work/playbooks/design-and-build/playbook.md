# Design and build playbook

For designing, prototyping or building a digital product. The professional work standard (`../../standard.md`) applies. Engineering concerns for backend, data, security, reliability and testing are in `../engineering-checks.md`, with stack specifics in `../stack-checks.md`; this playbook adds product, UX, technology selection and delivery.

The always-applied rule says when to read it. Reviewing a built product's code goes to `../code-review/playbook.md`; design and UX review stay here. A project's own design standards win over section 3.

## 1. Understand the product first

Identify, as far as the request and context allow:

- what is being made and for which industry, domain and business context;
- the target users, their needs, abilities, expectations and environment, and their frequent tasks;
- the end-to-end journeys the product must support, and the outcome the business needs from it;
- device, platform, accessibility, performance, security and integration constraints;
- the deliverable level (section 2).

Do not start from a template because the request contains "website", "dashboard", "mobile app" or "API". A hospital, bank, airline, shop, school, government service, logistics operation and developer tool have different users, risks, vocabulary and workflows, and must not look or behave alike.

| Domain | Considerations that usually matter |
|---|---|
| Healthcare | Trust, accessibility, privacy, plain language, appointment and care journeys |
| Banking, payments | Accuracy, transaction clarity, confirmation, error recovery, auditability |
| E-commerce | Discovery, comparison, price clarity, stock, checkout confidence, returns |
| Travel, airline | Search, itinerary clarity, time zones, disruption handling, changes |
| Government | Clarity, inclusiveness, identity, eligibility, task completion |
| Education | Learner needs, structure, progress, comprehension |
| Real estate | Property discovery, location, facts, images, enquiries, viewings |
| Enterprise operations | Role-based workflows, dense information, permissions, traceability, efficiency |
| Developer platform | Discoverability, correct examples, API clarity, diagnostics, documentation |
| Logistics | Shipment status, exception handling, location, scanning, operational visibility |

These are starting points to confirm, not templates. Use supplied research and requirements and label assumptions when there is none. Do not stereotype users, and do not invent brand guidelines, user research, legal or clinical content, business rules or integration contracts.

Map each important journey end to end: main path, alternates, errors, empty states, cancellation, recovery, completion. Decide what users see first, decide on, and can leave secondary; do not give every item equal weight. Ask only what blocks good work; otherwise make a low-risk assumption, state it when it affects the result, and build a coherent first version.

## 2. Completion levels

Say which level is being delivered:

1. Concept or visual exploration.
2. Static mockup.
3. Clickable prototype with simulated behaviour.
4. Functional application using real data or services.
5. Production-oriented implementation.

Never substitute one level for another silently. Never present simulated behaviour as real: a simulated payment, booking, clinical workflow or backend operation is labelled as simulated. Prototype data is coherent and representative.

## 3. UI and UX

Design from the user's task. For each important screen settle: what the user is trying to do, what they need to know to decide next, the primary action, what could confuse them or cause a mistake, what happens on failure, and how they know the task is done. Nothing competes with the primary task.

**Design language.** Choose colour, type, layout, density, imagery, icons and motion from the product identity and any supplied brand, domain expectations, content and density, trust and urgency, contrast, and device. A compact table suits an enterprise tool, calm clear language a patient service, strong imagery a retail brand. Suitability comes from understanding the product, not from a surface cliché.

**Default AI aesthetics need a product reason.** Not as automatic choices: purple or blue gradients and fashionable accents; oversized hero headings and generic slogans; rounded cards for every item; glassmorphism, glow, floating blobs, decorative animation; a generic dashboard layout unrelated to the workflow; icon-and-card grids in place of information architecture; placeholder copy, fake metrics, fake testimonials or invented logos; the same layout across unrelated industries.

**Design system, when scope warrants.** Colour roles and semantic states, type scale, spacing and grid, breakpoints, the components the product uses, focus, hover, pressed, disabled, loading, success, warning and error states, icon and imagery style, motion. Keep it smaller than the product.

**Accessibility is part of correctness.** Target the current WCAG AA level (2.2 at the time of writing) for the web unless the user or the applicable requirement says otherwise, and the platform's own guidance elsewhere. At minimum: semantic structure and labels, keyboard access with visible focus, contrast, screen-reader names and state announcements, form labels and understandable errors, text resizing and zoom, touch target size, reduced motion, status not conveyed by colour alone, accessible tables, dialogs, menus and dynamic updates. Claim conformance only with test evidence.

**Responsive and device-appropriate.** Design for the real target devices: do not shrink a desktop layout onto a phone, prioritise mobile tasks deliberately, use the platform's navigation and input patterns, consider touch, keyboard, pointer, screen reader and orientation, avoid horizontal overflow and clipped content, keep critical actions discoverable.

**Content and microcopy.** Write for the user in domain language with specific action labels. Explain consequences before an irreversible action. Give validation and recovery guidance and clear status messages. No jargon, vague labels, fake urgency or filler, and no placeholder text in a deliverable presented as complete. Have domain experts validate clinical, legal, financial or regulatory wording.

**Interaction states.** Loading, disabled, validation and error, success and confirmation, empty and no-results, cancellation and recovery, feedback after each action, and confirmation or prevention for destructive or high-impact actions. A control that looks clickable does something.

**Visual restraint.** Use whitespace, hierarchy, alignment, contrast and type deliberately. Avoid excess cards and borders, many accent colours, needless animation, icons that carry no meaning, walls of text, uneven spacing, inconsistent components, and effects that cost legibility or performance. Minimal is not the goal; as simple as the real work allows is.

## 4. Architecture and technology

**From requirements.** Before choosing a stack or architecture consider the functional needs and quality attributes, expected scale, traffic, latency and availability, data sensitivity and security boundaries, integrations, deployment environment and operations capability, team skills, cost, maintainability and support horizon. Do not default to microservices, serverless, a framework or a database without a reason. Choose the simplest architecture that satisfies the requirements and leaves a path for change. Explain a material architectural change.

**Frontend and mobile.** For web: semantic HTML, component boundaries and state ownership, routing, forms, validation and data fetching, bundle size, rendering and caching, safe rendering of user input, maintainable styling and tokens, tests of key journeys. For mobile, choose native, cross-platform or web/PWA from device integration, performance, offline behaviour, platform conventions, accessibility, distribution and maintenance.

**Current documentation first.** Training knowledge is not the source of truth for framework behaviour, API versions, package compatibility, platform requirements, security guidance, accessibility standards or recommended patterns. Check current authoritative documentation for the version the project uses; when it cannot be reached, say so and do not present version-sensitive claims as verified. Source order:

1. Official standards and specifications.
2. Official framework, platform and library documentation.
3. Official release notes, migration guides and security advisories.
4. Maintainer-authored examples and repositories.
5. Widely respected engineering references.
6. Community discussion, marked as experience and not requirement.

Do not rely on outdated tutorials, SEO articles, loose snippets or unverified posts when official documentation exists. Match the reference to the product: W3C WCAG and WAI-ARIA, MDN and WHATWG for the web platform, Android Developers and Material for Android, Apple Human Interface Guidelines for Apple platforms, OWASP for security, OpenAPI for APIs, and each framework's own documentation.

**Selecting a technology.** Evaluate fit for the workflows, maturity and maintenance, stability and release cadence, documentation, security posture and known vulnerabilities, ecosystem, accessibility support, performance and resources, compatibility with the existing stack, licence and operating cost, and whether the team can maintain it. Popularity shows adoption, not suitability. Prefer established, maintained, documented tools over obscure ones that meet the need. Do not replace a suitable stack to use something newer, and do not choose a framework, library, architecture, style or AI tool because it is fashionable.

**Before adding or upgrading a dependency.** Inspect the project's runtime, framework and package versions; check the official compatibility requirements, release notes and migration guidance, and security advisories where relevant; avoid mixing incompatible majors; pin or constrain per the project; never invent package names, APIs, configuration keys or command-line options; do not upgrade unrelated dependencies.

**Say what was chosen.** For a material decision state what was selected, why it fits, which current documentation informed it, and the trade-off or version constraint. Keep it proportional.

## 5. Delivery gates

Confirm the deliverable: design direction, wireframe or mockup, clickable prototype, functional frontend, mobile app, backend or API, full stack, production-oriented solution, or review or extension of an existing system. If the request is clear, proceed; otherwise ask one question or state the assumption.

- **Complete journeys.** For each critical journey check entry and navigation, required data and validation, the main action and result, loading, empty, error and success states, cancellation, retry and recovery, responsive and accessible behaviour, and permission and security boundaries.
- **Every visible control works.** Buttons do what they say, links go somewhere meaningful, forms validate and respond, menus and dialogs open, close and handle the keyboard, filters, sort, pagination and search work if shown as functional, disabled controls have a visible reason. No decorative control that looks operational.
- **Verify.** Run what the environment allows: build and type checks, unit and integration tests, lint, browser or device rendering, responsive viewports, accessibility checks, API and integration checks, security and dependency checks, performance of important paths. Report what ran and what did not.
- **Review as the user.** Can they tell what the product does, find the main task, read the language, scan the key information, recover from errors, use it on the intended device, and make sense of the whole journey?
- **Review as the maintainer.** Is the code organised, are dependencies justified and supported, are conventions consistent, are configuration and secrets safe, are failures observable, are tests meaningful, are setup and run instructions accurate, are limitations documented?
- **Handover.** What was created or changed, how to run or preview it, important decisions, what was tested, known limitations, assumptions and simulated behaviour, and any action the user must take. Do not bury the deliverable under explanation.
