# TDD-AUTH-001 – Authentication Service Technical Detailed Design

| Attribute | Value |
|---|---|
| System | Banking Payment Platform |
| Service | Authentication Service (`auth-service`) |
| Author | Solution Designer / Technical Lead |
| Version / status | 1.0 / Sample for review |
| Runtime | Java 21 / Spring Boot (illustrative) |
| Persistence | PostgreSQL |
| Temporary security state | Redis |
| Messaging | Kafka |
| API | REST/JSON |
| Business requirement | [BR-AUTH-001](01-business-requirements.md) |
| API contract | [API-AUTH-001](02-rest-api-and-business-processing.md) |
| Field mapping | [MAP-AUTH-001](03-api-field-and-business-mapping.md) |
| Frontend errors | [ERR-AUTH-001](04-frontend-api-error-mapping.md) |
| Data/event mapping | [DATA-AUTH-001](05-data-and-kafka-mapping.md) |
| Delivery backlog | [BKL-AUTH-001](07-delivery-backlog.md) |

## 1. Purpose and scope

This document defines the components, processing sequences, persistence model, integration behavior, security controls, and operational design required to implement the Authentication Service.

### In scope

- Login with username/password.
- Credential and account-status verification through User Management.
- Failed-attempt tracking and lockout control.
- Access JWT and refresh-token issuance and rotation.
- Session creation and logout.
- Login/logout/security event publication through a transactional outbox.
- Error handling, observability, deployment, and recovery.

### Out of scope

User registration, password reset, MFA enrollment, role administration, and payment authorization.

## 2. Architecture

### 2.1 Component diagram

```mermaid
flowchart LR
    Client["Web / Mobile"]
    Gateway["API Gateway"]
    Auth["Authentication Service"]
    UM["User Management Service"]
    Redis[("Redis<br/>Attempt / lock state")]
    DB[("PostgreSQL<br/>Session / token / outbox")]
    Relay["Outbox Publisher"]
    Kafka[("Kafka")]
    Audit["Audit Consumer"]
    Notify["Notification Consumer"]
    KMS["Secrets Manager / KMS"]

    Client -->|"HTTPS REST"| Gateway
    Gateway --> Auth
    Auth -->|"Credential verification"| UM
    Auth <-->|"Attempt counter / lock"| Redis
    Auth -->|"Session, token hash, outbox"| DB
    DB --> Relay
    Relay --> Kafka
    Kafka --> Audit
    Kafka --> Notify
    Auth --> KMS
```

### 2.2 Responsibility boundaries

| Component | Owns | Does not own |
|---|---|---|
| API Gateway | Routing, TLS edge, request limits, correlation | Authentication business decision |
| Authentication Service | Login orchestration, session and token lifecycle | User profile/credential master |
| User Management | User identity, credential verification, account status | Authentication session |
| PostgreSQL | Durable session, refresh-token state, outbox | User credential master |
| Redis | Failed-attempt counter and temporary lock marker | Authoritative session state |
| Kafka | Event transport | Login response or authentication decision |
| Consumers | Audit/notification processing | Token issuance |

### 2.3 Key design decisions

| ID | Decision | Reason |
|---|---|---|
| ADR-AUTH-01 | User Management verifies credentials; Auth Service does not store passwords | Clear credential ownership |
| ADR-AUTH-02 | PostgreSQL is authoritative for session and refresh-token state | Durable revocation and atomic rotation |
| ADR-AUTH-03 | Redis stores only temporary login-attempt/lock state | Avoid Redis becoming an inconsistent session system of record |
| ADR-AUTH-04 | Refresh tokens are opaque random values; only HMAC hashes are stored | Reduce impact of database disclosure |
| ADR-AUTH-05 | Session, refresh-token hash, and required outbox event commit in one DB transaction | Prevent successful login without durable state or lost event |
| ADR-AUTH-06 | Login failure response is generic | Prevent account enumeration |
| ADR-AUTH-07 | Refresh rotation locks the old token row | Prevent two concurrent requests consuming one token |
| ADR-AUTH-08 | Kafka publication is at-least-once; consumers deduplicate by event ID | Practical outbox delivery semantics |

## 3. Runtime and integration design

### 3.1 Login sequence

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as Web/Mobile
    participant GW as API Gateway
    participant AUTH as Authentication Service
    participant R as Redis
    participant UM as User Management
    participant DB as PostgreSQL

    User->>FE: Enter username/password
    FE->>GW: POST /api/v1/auth/login
    GW->>AUTH: Request + correlation ID
    AUTH->>AUTH: Validate schema and request limits
    AUTH->>R: Check lock and attempt policy
    R-->>AUTH: Eligible to attempt
    AUTH->>UM: Verify credentials and account status
    UM-->>AUTH: userRef + verification result + status
    alt Invalid or ineligible
        AUTH->>R: Increment failed-attempt counter
        AUTH-->>FE: 401 AUTH-FAILED
    else Valid and eligible
        AUTH->>AUTH: Generate session ID, JWT and random refresh token
        AUTH->>DB: BEGIN
        AUTH->>DB: Insert AUTH_SESSION
        AUTH->>DB: Insert refresh-token HMAC hash
        AUTH->>DB: Insert USER_LOGGED_IN outbox event
        AUTH->>DB: COMMIT
        DB-->>AUTH: Commit successful
        AUTH->>R: Reset applicable attempt counter
        AUTH-->>FE: 200 token response
    end
```

### 3.2 Processing rules

1. Validate request syntax before calling dependencies.
2. Evaluate mandatory lockout controls. If Redis is unavailable and policy cannot be evaluated, fail closed.
3. Call User Management with bounded connect/read timeouts and service-to-service authentication.
4. Treat unknown user, wrong password, and ineligible account as the same public login failure.
5. Generate tokens only after credential verification succeeds.
6. Persist session, refresh-token hash, and login outbox event in one transaction.
7. Return success only after commit.
8. Reset the failed-attempt state after successful authentication. If reset fails, record operational telemetry; do not undo a committed session unless policy requires it.

### 3.3 User Management integration

User Management owns credential verification and account eligibility. The internal integration must:
- Use service authentication and approved encrypted transport.
- Have bounded timeouts and no unbounded retry.
- Return a stable `userRef`, credential-valid result, and account status.
- Never return a credential verifier to the web/mobile client.
- Avoid distinguishing user-not-found from wrong-password in public error mapping.

### 3.4 Refresh sequence

```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant AUTH as Authentication Service
    participant DB as PostgreSQL

    Client->>AUTH: POST /api/v1/auth/refresh
    AUTH->>AUTH: Validate request; HMAC refresh token
    AUTH->>DB: BEGIN; SELECT token FOR UPDATE
    AUTH->>DB: Check expiry, consumed/revoked, session and user status
    alt Valid unused token
        AUTH->>DB: Mark old token consumed
        AUTH->>DB: Insert replacement token hash
        AUTH->>DB: COMMIT
        AUTH-->>Client: 200 new token pair
    else Previously consumed token
        AUTH->>DB: Revoke token family and session
        AUTH->>DB: Insert security outbox event
        AUTH->>DB: COMMIT
        AUTH-->>Client: 401 SESSION-INVALID
    else Invalid/expired/revoked
        AUTH->>DB: ROLLBACK
        AUTH-->>Client: 401 SESSION-INVALID
    end
```

The old-token consumption and replacement insert must be in one transaction. A row lock or equivalent compare-and-set is required. Only one concurrent request can succeed.

### 3.5 Logout sequence

```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant AUTH as Authentication Service
    participant DB as PostgreSQL
    participant R as Redis

    Client->>AUTH: POST /api/v1/auth/logout + Bearer JWT
    AUTH->>AUTH: Validate JWT and session ownership
    AUTH->>DB: BEGIN
    AUTH->>DB: Revoke AUTH_SESSION
    AUTH->>DB: Revoke active refresh tokens
    AUTH->>DB: Insert USER_LOGGED_OUT outbox event
    AUTH->>DB: COMMIT
    AUTH->>R: Remove optional cached session state
    AUTH-->>Client: 204 No Content
```

Logout is idempotent for a session owned by the caller. The service must not allow a caller to revoke another user's session.

### 3.6 Access-token validation and revocation

Access tokens are signed JWTs. Resource services or a trusted gateway validate:
- Signature and allowed algorithm.
- Issuer and audience.
- Expiry and not-before.
- Subject and session ID (`sid`).
- Required scopes/claims.

A short-lived JWT is not immediately revoked merely because the refresh-token family is revoked. If immediate access-token revocation is required, resource services must check session status or a revocation mechanism. The sample default is a 15-minute access-token lifetime; Security must approve this trade-off.

## 4. REST API design

The authoritative endpoint and field contract is [API-AUTH-001](02-rest-api-and-business-processing.md). This section records implementation constraints.

| Operation | Endpoint | Important implementation rule |
|---|---|---|
| Login | `POST /api/v1/auth/login` | No token until DB transaction commits |
| Refresh | `POST /api/v1/auth/refresh` | Atomic single-use token rotation |
| Logout | `POST /api/v1/auth/logout` | Caller/session ownership enforced; idempotent |

### 4.1 Error handling

Use a centralized exception mapper. Do not return exception messages, SQL details, hostnames, stack traces, or secret values.

| Condition | HTTP / code |
|---|---|
| Request validation | 400 `REQ-INVALID` |
| Login failure (unknown/wrong/ineligible/locked) | 401 `AUTH-FAILED` |
| Invalid refresh token (all invalid states) | 401 `SESSION-INVALID` |
| Missing/invalid access token | 401 `AUTH-UNAUTHENTICATED` |
| Session belongs to another user | 403 `AUTH-SESSION-FORBIDDEN` |
| Throttling | 429 `AUTH-THROTTLED` |
| Required dependency unavailable | 503 `AUTH-DEPENDENCY-UNAVAILABLE` |
| Unexpected error | 500 `AUTH-INTERNAL-ERROR` |

Frontend behavior is defined in [ERR-AUTH-001](04-frontend-api-error-mapping.md).

## 5. Persistence design

### 5.1 Entity relationship

```mermaid
erDiagram
    AUTH_SESSION ||--o{ AUTH_REFRESH_TOKEN : contains
    AUTH_SESSION ||--o{ AUTH_OUTBOX : produces

    AUTH_SESSION {
        uuid session_id PK
        varchar user_ref
        varchar status
        timestamptz created_at
        timestamptz expires_at
        timestamptz revoked_at
    }
    AUTH_REFRESH_TOKEN {
        uuid refresh_token_id PK
        uuid session_id FK
        varchar token_hash UK
        uuid token_family_id
        timestamptz expires_at
        timestamptz consumed_at
        timestamptz revoked_at
    }
    AUTH_OUTBOX {
        uuid event_id PK
        varchar aggregate_id
        varchar event_type
        jsonb payload
        timestamptz created_at
        timestamptz published_at
    }
```

Field definitions and constraints are maintained in [DATA-AUTH-001](05-data-and-kafka-mapping.md).

### 5.2 Transaction boundaries

| Operation | Transaction |
|---|---|
| Successful login | Insert session + refresh-token hash + login outbox event atomically |
| Refresh | Lock/consume old token + insert replacement atomically |
| Refresh-token reuse response | Revoke family/session + insert security event atomically |
| Logout | Revoke session + active refresh tokens + logout outbox event atomically |
| Outbox publish | Publish outside DB transaction; mark published after broker acknowledgement |

Redis is not part of a PostgreSQL transaction. It is used only for temporary attempt/lock state. Do not make the login response depend on a Redis session record.

### 5.3 Illustrative DDL

```sql
CREATE TABLE auth_session (
    session_id UUID PRIMARY KEY,
    user_ref VARCHAR(100) NOT NULL,
    client_type VARCHAR(20),
    device_ref VARCHAR(150),
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ
);

CREATE INDEX idx_auth_session_user_status
    ON auth_session(user_ref, status);

CREATE TABLE auth_refresh_token (
    refresh_token_id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES auth_session(session_id),
    user_ref VARCHAR(100) NOT NULL,
    token_hash VARCHAR(128) NOT NULL UNIQUE,
    hash_key_version VARCHAR(30) NOT NULL,
    token_family_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX idx_refresh_session
    ON auth_refresh_token(session_id);

CREATE INDEX idx_refresh_family
    ON auth_refresh_token(token_family_id);

CREATE TABLE auth_outbox (
    event_id UUID PRIMARY KEY,
    aggregate_type VARCHAR(40) NOT NULL,
    aggregate_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(60) NOT NULL,
    event_version INTEGER NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    published_at TIMESTAMPTZ,
    publish_attempts INTEGER NOT NULL DEFAULT 0,
    last_error_code VARCHAR(80)
);

CREATE INDEX idx_outbox_pending
    ON auth_outbox(created_at)
    WHERE published_at IS NULL;
```

DDL is illustrative; confirm naming, partitioning, retention, and indexing against platform standards and expected volume.

## 6. Redis design

| Key | Value | TTL | Use |
|---|---|---|---|
| `auth:attempt:{account-key}` | Failed-attempt count | Policy window | Login failure tracking |
| `auth:lock:{account-key}` | Lock marker | Policy duration | Temporary lockout |

`account-key` is an HMAC of the normalized username using a dedicated key. Raw usernames are not used as Redis key names.

Failure behavior:
- Redis timeout/unavailable: fail closed for login because the required attempt control cannot be evaluated.
- Use bounded command timeout and bounded retry.
- Alert on Redis connection errors, latency, evictions, and memory pressure.
- Do not use Redis as the authoritative session store.

## 7. Kafka and outbox design

### 7.1 Events

| Topic | Event type | Trigger |
|---|---|---|
| `auth.user.login.v1` | `USER_LOGGED_IN` | Successful login transaction |
| `auth.user.logout.v1` | `USER_LOGGED_OUT` | Successful logout transaction |
| `auth.security.alert.v1` | `REFRESH_TOKEN_REUSE_DETECTED` | Consumed refresh token presented again |

Common envelope and field mapping are in [DATA-AUTH-001](05-data-and-kafka-mapping.md).

### 7.2 Outbox process

```mermaid
flowchart LR
    SVC["Authentication Service"] -->|"Single DB transaction"| DB[("PostgreSQL")]
    DB --> OB["Outbox rows"]
    OB --> RELAY["Outbox Publisher"]
    RELAY -->|"At-least-once"| K["Kafka"]
    K --> C["Audit / Notification Consumers"]
    C -->|"Deduplicate by eventId"| DONE["Business processing"]
```

Publisher rules:
1. Select pending rows in bounded batches.
2. Publish using `eventId` as the event identity and `userRef` as partition key unless ordering requirements dictate otherwise.
3. Mark `published_at` only after broker acknowledgement.
4. Retry transient failures with bounded backoff.
5. Alert on oldest pending event age and repeated publish failure.
6. Retain/replay according to platform event-retention policy.

Consumers must be idempotent. A publisher crash after Kafka accepts a message but before the DB update can cause duplicate delivery.

## 8. Security design

- User Management remains the credential authority; Auth Service does not persist passwords or password hashes.
- Passwords are passed only over the approved internal secure channel and are never logged.
- Access JWTs are signed with an approved asymmetric key; key material is held in KMS/secrets management.
- Refresh tokens are cryptographically random, high entropy, and stored only as HMAC-SHA-256 hashes. Store the hash-key version to support key rotation.
- Never log raw access or refresh tokens.
- Apply rate limiting at gateway and service layers.
- Return generic login failure for unknown user, wrong password, inactive account, and account lockout.
- Validate issuer, audience, expiry, signature, and required claims for JWTs.
- Restrict DB, Redis, Kafka, and internal API access using service identity and least privilege.
- Define key rotation, secret rotation, and emergency revocation procedures with Security.

## 9. Non-functional design

The actual targets must come from the platform NFR baseline. The following are design considerations, not approved SLAs:

| Area | Design |
|---|---|
| Scalability | Stateless service instances; durable state externalized |
| Performance | Bound User Management and DB calls; index session/token lookups |
| Availability | Multiple service instances across failure domains |
| Dependency behavior | Bounded timeouts; fail closed for required security checks |
| Recovery | PostgreSQL backup/restore; Redis counters may expire/rebuild per policy; outbox replay |
| Consistency | PostgreSQL transaction is authoritative for session/token changes |
| Observability | Correlation ID across gateway, Auth, User Management, DB/outbox publisher |

## 10. Logging and monitoring

### 10.1 Log fields

- Timestamp (UTC)
- Level
- Service and version
- Correlation ID
- Operation name
- Outcome category
- Sanitized internal reason code
- Duration
- Dependency name and result where applicable

Do not log passwords, raw tokens, full authorization headers, or unnecessary personal data.

### 10.2 Metrics

- Login requests by outcome category (not raw username)
- Login and refresh latency
- Credential verification dependency latency/errors
- Redis attempt-control latency/errors
- Refresh-token rotation conflicts/reuse detections
- Active sessions and token issuance volume
- Outbox pending count and oldest pending age
- Kafka publish failures and consumer lag (owned by consumers/platform)

## 11. Failure handling

| Failure | Expected behavior |
|---|---|
| User Management timeout | No login; return 503 |
| Redis unavailable during mandatory attempt check | Fail closed; return 503 |
| PostgreSQL unavailable during login | No token response; return 503 |
| PostgreSQL failure during refresh | No replacement token; return 503 |
| Kafka unavailable | Business transaction remains committed; outbox stays pending |
| Outbox publisher crashes after Kafka publish | Possible duplicate; consumer deduplicates |
| Refresh token reused | Revoke family/session and emit security event; generic 401 |
| Redis counter reset/eviction | Follow approved security policy; monitor and alert |

## 12. Deployment and configuration

Configuration must be externalized and secret values must be injected from approved secret management.

| Setting | Example / rule |
|---|---|
| `AUTH_ACCESS_TOKEN_TTL` | 900 seconds (sample; Security approval required) |
| `AUTH_REFRESH_TOKEN_TTL` | 2,592,000 seconds (sample; Security approval required) |
| `AUTH_LOGIN_FAILURE_WINDOW` | Security-owned configuration |
| `AUTH_LOGIN_FAILURE_THRESHOLD` | Security-owned configuration |
| `AUTH_LOGIN_LOCK_DURATION` | Security-owned configuration |
| `USER_MANAGEMENT_CONNECT_TIMEOUT` | Platform standard; bounded |
| `USER_MANAGEMENT_READ_TIMEOUT` | Platform standard; bounded |
| `DB_POOL_SIZE` | Capacity-tested per replica |
| `REDIS_COMMAND_TIMEOUT` | Platform standard; bounded |
| `OUTBOX_BATCH_SIZE` | Tuned using DB and Kafka capacity |

## 13. Test strategy

| Test level | Coverage |
|---|---|
| Unit | Field validation, business rules, token hash, error mapping |
| Component | Login orchestration, refresh rotation, logout |
| Integration | User Management, PostgreSQL, Redis, Kafka/outbox |
| Contract | API schema, error schema, event schema |
| Security | Account enumeration, token handling, secret/log masking, access control |
| Concurrency | Two simultaneous refreshes with same token |
| Resilience | User Management/Redis/DB/Kafka unavailable |
| End-to-end | Web/mobile login, refresh, logout and expired-session journey |

## 14. Implementation structure

Illustrative Spring package layout:

```text
com.bank.payment.auth
├── api
│   ├── LoginController
│   ├── RefreshController
│   ├── LogoutController
│   ├── request
│   └── response
├── application
│   ├── LoginService
│   ├── RefreshSessionService
│   └── LogoutService
├── domain
│   ├── AuthenticationResult
│   ├── Session
│   └── RefreshToken
├── integration
│   └── usermanagement
├── persistence
│   ├── entity
│   ├── repository
│   └── outbox
├── security
│   ├── JwtTokenService
│   ├── RefreshTokenHasher
│   └── LoginAttemptService
├── messaging
│   └── OutboxPublisher
└── observability
```

## 15. Related documents

- Business rules and acceptance: [BR-AUTH-001](01-business-requirements.md)
- REST contract and processing: [API-AUTH-001](02-rest-api-and-business-processing.md)
- Field mapping: [MAP-AUTH-001](03-api-field-and-business-mapping.md)
- Frontend errors: [ERR-AUTH-001](04-frontend-api-error-mapping.md)
- DB/Kafka mapping: [DATA-AUTH-001](05-data-and-kafka-mapping.md)
- Delivery backlog records: [BKL-AUTH-001](07-delivery-backlog.md)
