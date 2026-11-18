# Stack checks

Checks that only make sense for a particular stack, used with `engineering-checks.md` when building or reviewing (`code-review/playbook.md`). Apply the section for the stack the change uses. Run only commands the repository defines, through its wrapper and profiles.

## 1. Java and Spring Boot

Validation commands (Maven; for Gradle use the wrapper's `test` and `check`):

```bash
./mvnw clean test
./mvnw verify
./mvnw -Dtest=PaymentServiceTest test
./mvnw dependency:tree
./mvnw spotless:check
```

Checks:

- Are `@Transactional` boundaries on the intended public method, and does a self-invocation bypass the proxy?
- Are Spring bean scopes and injected dependencies right for shared state?
- Could lazy loading cause N+1 queries or session errors outside the transaction?
- Are exceptions translated once, at the API or message boundary, with the failure category kept?
- Is the Kafka listener's key the business ordering key, and are offsets committed after processing completes?
- Do pools, timeouts and retry limits come from configuration with safe defaults?

Example comments:

> **Important** — This catches `Exception` and returns `false`, so the caller cannot tell a business rejection from a database or network failure. Please keep the failure category and map it at the service boundary.

> **Blocking** — The downstream call succeeds before the database transaction commits. If the transaction rolls back the external effect remains. Please explain the consistency strategy and add a failure-path test.

> **Minor** — This repository call is inside the loop and adds one round trip per payment. Can the records be fetched in one query?

## 2. Angular

Validation commands:

```bash
npm ci
npm run lint
npm run test -- --watch=false
npm run build
```

Where the project uses the Angular CLI directly: `npx ng test --watch=false` and `npx ng build`.

Checks:

- Are components focused, with reusable business rules in services?
- Are subscriptions released, or are the `async` pipe or signals used? Can repeated subscriptions trigger duplicate HTTP requests?
- Do loading, empty, error and success states each show differently?
- Do reactive form validators match the backend validation?
- Is user input rendered through Angular's sanitization, never bypassed? A route guard is not authorization.
- Are API models typed rather than cast to `any`?
- Do labels, keyboard behaviour and focus handling work, and do tests cover the changed interaction?

Example comments:

> **Important** — This subscription is created each time the dialog opens and is not disposed when it closes, so reopening can trigger duplicate requests. Please use the lifecycle cleanup pattern already used in this module.

> **Minor** — A successful empty response is shown like a failed request. Could we use the existing empty-state component?

## 3. React and TypeScript

Validation commands (run only scripts the repository has):

```bash
npm ci
npm run lint
npm test -- --run
npm run typecheck
npm run build
```

Checks:

- Is state held at the lowest component that needs it, and is derived data calculated rather than copied into `useState`?
- Are effects used for synchronizing with something external, with correct dependencies and cleanup?
- Can a stale closure read an old value, or can an effect or handler fire duplicate requests?
- Are list keys stable and based on record identity?
- Are API responses and props typed?
- Is memoization justified by a measured or evident render problem?
- Are accessibility semantics and keyboard interaction kept?

Example comments:

> **Important** — `filters` is recreated on every render but is an effect dependency, so the API can be called repeatedly. Please stabilize the dependency or trigger the request from the filter-change action.

> **Minor** — The list uses the array index as its key; reordering can attach component state to the wrong record. Could we use the stable payment ID?
