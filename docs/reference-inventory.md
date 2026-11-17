# Repo structural inventory (contract)

Written at `sources/inventory/<repo-id>.json` when `aik ingest repo` or `aik sync` refreshes a code source (unreleased engine). Committed like `sources/normalized/`; hash recorded on the manifest entry as `inventory_hash`.

## JSON shape

| Field | Meaning |
|--------|---------|
| `schema` | Always `aik-inventory-1` for this contract |
| `repo` | Source id (same as manifest `id`) |
| `commit` | Git commit the inventory was built from |
| `generated_at` | `YYYY-MM-DD` (UTC date on the machine that ran ingest; unchanged when content hash is unchanged) |
| `extractor_version` | Integer; bump when extractors change — `aik sync` rebuilds when this or `inventory_hash` drifts |
| `items` | Array of structural facts (see below) |
| `truncated` | Optional list when caps cut output: `kind`, `reason`, `limit`, `dropped`, `files_total`, `files_sample` (first 20 paths) |
| `notes` | Optional strings (`no inventory: no clone`, `framework:spring`, …) |

Each **item**:

| Field | Meaning |
|--------|---------|
| `kind` | Category (`openapi`, `gateway-route`, `env-var`, `env-placeholder`, `env-reference`, `config-key`, `http-endpoint`, `message-queue`, `compose-service`, `docker-cmd`, `makefile-target`, `python-requirement`, `entrypoint` for `@SpringBootApplication`, …) |
| `name` | Human key (path, env name, endpoint label, …) |
| `repo` | Source id |
| `commit` | Same as top-level `commit` |
| `path` | Repo-relative file path (posix `/`) |
| `start`, `end` | 1-based inclusive line range for citations |
| `detail` | Optional non-secret scalar (redacted when the key or value looks secret-shaped — see **Redaction**) |
| `unresolved` | Optional `true` for framework facts that could not be resolved |

Citations use the existing code form: `[<repo>@<commit>] <path>:<start>-<end>`.

## Example (minimal)

```json
{
  "schema": "aik-inventory-1",
  "repo": "api-gateway",
  "commit": "01117ba9c0ffee",
  "generated_at": "2026-11-17",
  "items": [
    {
      "kind": "config-key",
      "name": "server.port",
      "repo": "api-gateway",
      "commit": "01117ba9c0ffee",
      "path": "src/main/resources/application.yml",
      "start": 2,
      "end": 2,
      "detail": "8080"
    },
    {
      "kind": "http-endpoint",
      "name": "GET /actuator/health",
      "repo": "api-gateway",
      "commit": "01117ba9c0ffee",
      "path": "src/main/java/com/example/HealthController.java",
      "start": 14,
      "end": 14,
      "detail": "GET"
    }
  ]
}
```

## Configuration (`aik.config.yaml`)

Optional `inventory:` block (defaults shown):

```yaml
inventory:
  max_file_bytes: 256000
  max_items_per_repo: 20000
  max_items_per_kind: 5000
  include_git_authors: false   # privacy: author names off by default (repo snapshot already omits them)
```

## Redaction (`safe-value.mjs`)

Inventory JSON must never embed live secrets. Values are dropped when:

- They match shared `SECRET_PATTERNS` from `secrets.mjs` (tokens, PEM blocks, `user:password@` URLs, etc.).
- They match the inventory-only URL pattern, which also accepts an **empty user** (`redis://:password@host` — `secrets.mjs:11` still requires a non-empty user for KB lint; only inventory uses the broader pattern).
- The **key** matches sensitive substrings (case-insensitive): `password`, `passwd`, `passphrase`, `secret`, `credential`, `privatekey` / `private-key`, `apikey` / `api-key`, `signing`, `keystore`, `truststore`.
- Or a key **segment** matches after splitting on `.`, `_`, `-`, `/` and camelCase humps: `token`, `pwd`, `auth`, `salt`, `dsn`, `cert`, `jwk`, plus the substring list above.

Narrow **keep** exceptions (plain `https://` values only): `token-uri` / `tokenUri` / `token-url`, `issuer-uri`, `jwk-set-uri`, `auth-url`; plus keys containing `keyboard` or `monkey`. When in doubt, redact.

## Citation line accuracy

- **`package.json`:** `start` / `end` are the line of each `"name":` inside the correct block (`scripts`, `dependencies`, `devDependencies`, …), not the first duplicate name in the file.
- **`pom.xml`:** `maven-dependency` cites the line of `<artifactId>` inside each `<dependency>` block (duplicate artifact ids in profiles get distinct lines).

## Config file selection

Tracked `.yml` / `.yaml` / `.properties` files are scanned for keys and `${VAR:default}` placeholders when they look like configuration: `application*.yml`, paths under `config/` or `resources/`, service-named files such as `config/<service>/<service>.yml`, and other tracked YAML except OpenAPI/Swagger, `.github/workflows`, `docker-compose`, k8s/Helm templates, and lockfiles.

## Commands

- **Produced by:** `aik ingest repo`, `aik sync` (also when commit unchanged but inventory missing, `extractor_version` old, or `inventory_hash` mismatch), `aik ingest locate`.
- **Measured by:** `aik coverage` / `aik coverage --json` — inventory items cited when a code citation overlaps path+lines (commit may differ; stale commit noted separately). Document-line % and overall inventory % are **informational**. `aik coverage --min <pct>` exits non-zero when any **high-value kind** (see `engine/scripts/lib/high-value-kinds.mjs`) with items is below that percent cited.
- **Search:** `aik search` indexes inventory text when the corpus FTS index is enabled.

Reference-only repos (no clone) get a file with `notes: ["no inventory: no clone"]` and `items: []`.