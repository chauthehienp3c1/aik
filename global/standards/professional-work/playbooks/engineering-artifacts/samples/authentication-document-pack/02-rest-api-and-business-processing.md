# API-AUTH-001 – Authentication REST API and Business Processing

| Attribute | Value |
|---|---|
| Owner | API / Solution Design |
| BA approval | Required |
| Version / status | 1.0 / Sample for review |
| Source requirement | [BR-AUTH-001](01-business-requirements.md) |
| Related mapping | [MAP-AUTH-001](03-api-field-and-business-mapping.md) |
| Frontend errors | [ERR-AUTH-001](04-frontend-api-error-mapping.md) |
| Technical design | [TDD-AUTH-001](06-technical-design.md) |

## 1. Common API conventions

| Item | Contract |
|---|---|
| Base path | `/api/v1/auth` |
| Protocol | HTTPS |
| Format | JSON, UTF-8 |
| Timestamp | ISO-8601 UTC |
| Correlation | `X-Correlation-ID`; gateway generates one if absent |
| Error body | `code`, `message`, `correlationId`, `timestamp`, optional `details` |
| Login authentication | Not required; client/application access controls still apply |
| Refresh authentication | Refresh token in request body |
| Logout authentication | `Authorization: Bearer <access-token>` |
| Unknown fields | Ignored only if platform API standard allows; otherwise reject. Confirm globally. |
| Request size | Enforced by gateway and service |

## 2. API overview

| Operation | Method / path | Success | Purpose |
|---|---|---:|---|
| Login | `POST /api/v1/auth/login` | 200 | Verify credentials, create session, issue tokens |
| Refresh | `POST /api/v1/auth/refresh` | 200 | Rotate refresh token and issue new access token |
| Logout | `POST /api/v1/auth/logout` | 204 | Revoke current session |

## 3. Login

### 3.1 Request

`POST /api/v1/auth/login`

Headers:

```http
Content-Type: application/json
X-Correlation-ID: 4c2a...
```

Body:

```json
{
  "username": "jane.doe",
  "password": "example-only",
  "deviceId": "device-abc-123",
  "deviceType": "MOBILE"
}
```

| Field | Type | Required | Rule |
|---|---|---:|---|
| `username` | string | Yes | Trim leading/trailing whitespace only if identity policy confirms; max length per identity contract |
| `password` | string | Yes | Preserve exact value; never trim or log |
| `deviceId` | string | No | Opaque client device reference; max length per API standard |
| `deviceType` | enum | No | `WEB`, `MOBILE`, `OTHER` |

### 3.2 Business processing

1. Validate content type, JSON structure, mandatory fields, and field lengths.
2. Check the configured login-attempt/lockout state.
3. Call User Management credential verification over the approved internal channel.
4. If credentials or account eligibility fail, increment the failure counter and return the generic login failure.
5. If verification succeeds, clear/reset the relevant failure counter according to policy.
6. Generate a session ID, access JWT, and cryptographically random refresh token.
7. In one PostgreSQL transaction, insert the session, insert the refresh-token hash, and insert the `USER_LOGGED_IN` outbox event.
8. Commit. Only after commit succeeds, return the token response.
9. Publish the event asynchronously through the outbox publisher.

**Important:** The client must not receive a successful response if the durable session/token transaction fails.

### 3.3 Success response – 200

```json
{
  "accessToken": "<signed-jwt>",
  "refreshToken": "<opaque-random-value>",
  "tokenType": "Bearer",
  "expiresIn": 900,
  "refreshExpiresIn": 2592000,
  "sessionId": "2f1d4c44-...",
  "issuedAt": "2026-11-18T10:00:00Z"
}
```

| Field | Type | Meaning |
|---|---|---|
| `accessToken` | string | Signed short-lived access token |
| `refreshToken` | string | Opaque one-time-use refresh token |
| `tokenType` | string | Always `Bearer` |
| `expiresIn` | integer | Access-token lifetime in seconds |
| `refreshExpiresIn` | integer | Refresh-token lifetime in seconds |
| `sessionId` | string | Opaque session reference |
| `issuedAt` | string | Token issue time, UTC |

### 3.4 Error responses

| HTTP | API code | Condition | Frontend mapping |
|---:|---|---|---|
| 400 | `REQ-INVALID` | Malformed JSON or request validation failure | `FORM_VALIDATION_ERROR` |
| 401 | `AUTH-FAILED` | Unknown username, wrong password, or ineligible account | `LOGIN_FAILED` |
| 429 | `AUTH-THROTTLED` | Gateway/service rate limit exceeded | `TOO_MANY_REQUESTS` |
| 503 | `AUTH-DEPENDENCY-UNAVAILABLE` | Required credential/lockout dependency unavailable | `SERVICE_TEMPORARILY_UNAVAILABLE` |
| 500 | `AUTH-INTERNAL-ERROR` | Unexpected failure | `GENERAL_ERROR` |

The service must not return different external error codes for unknown username, wrong password, disabled account, or account lockout. A platform-wide 429 may be returned for request throttling; account-specific lockout must not disclose account existence.

## 4. Refresh token

### 4.1 Request

`POST /api/v1/auth/refresh`

```json
{
  "refreshToken": "<opaque-refresh-token>"
}
```

| Field | Type | Required | Rule |
|---|---|---:|---|
| `refreshToken` | string | Yes | Exact opaque value; never log |

### 4.2 Business processing

1. Validate request structure and token presence.
2. Calculate the token lookup hash using the configured server-side HMAC key.
3. Begin a database transaction and lock the matching refresh-token row.
4. Verify token existence, expiry, consumed/revoked state, token family, session status, and user eligibility.
5. If the token is valid, mark it consumed and insert its replacement in the same transaction.
6. If a consumed token is presented again, revoke the token family/session and record the security event according to policy.
7. Commit before returning the new token pair.

### 4.3 Success response – 200

Same response structure as login, with newly issued values and the existing `sessionId`.

### 4.4 Error responses

| HTTP | API code | Condition | Frontend mapping |
|---:|---|---|---|
| 400 | `REQ-INVALID` | Missing or malformed request field | `FORM_VALIDATION_ERROR` |
| 401 | `SESSION-INVALID` | Unknown, expired, revoked, or reused refresh token | `SESSION_EXPIRED` |
| 429 | `AUTH-THROTTLED` | Rate limit exceeded | `TOO_MANY_REQUESTS` |
| 503 | `AUTH-DEPENDENCY-UNAVAILABLE` | Required database/security dependency unavailable | `SERVICE_TEMPORARILY_UNAVAILABLE` |
| 500 | `AUTH-INTERNAL-ERROR` | Unexpected failure | `GENERAL_ERROR` |

Do not distinguish expired, revoked, unknown, and reused refresh tokens in the public response.

## 5. Logout

### 5.1 Request

`POST /api/v1/auth/logout`

Headers:

```http
Authorization: Bearer <access-token>
Content-Type: application/json
```

Body:

```json
{
  "sessionId": "2f1d4c44-..."
}
```

### 5.2 Business processing

1. Validate the access token and extract the authenticated user and session claims.
2. Validate the request and ensure the session belongs to the authenticated user.
3. In one PostgreSQL transaction, mark the session revoked, revoke active refresh tokens for that session, and insert the `USER_LOGGED_OUT` outbox event.
4. Commit.
5. Invalidate any Redis session cache entry, if present.
6. Return 204.

Logout of an already-revoked session owned by the caller is treated as successful. A caller must not be able to revoke another user's session.

### 5.3 Responses

| HTTP | API code | Condition |
|---:|---|---|
| 204 | — | Logout completed or session already revoked |
| 400 | `REQ-INVALID` | Missing/malformed session ID |
| 401 | `AUTH-UNAUTHENTICATED` | Missing, invalid, or expired access token |
| 403 | `AUTH-SESSION-FORBIDDEN` | Session does not belong to caller |
| 503 | `AUTH-DEPENDENCY-UNAVAILABLE` | Required persistence dependency unavailable |
| 500 | `AUTH-INTERNAL-ERROR` | Unexpected failure |

## 6. Standard error body

Example:

```json
{
  "code": "AUTH-FAILED",
  "message": "The username or password is incorrect.",
  "correlationId": "4c2a...",
  "timestamp": "2026-11-18T10:00:00Z",
  "details": []
}
```

Rules:
- `message` is safe for display only where the frontend mapping explicitly permits it. The frontend should normally use its own localized message.
- `details` must not contain credentials, tokens, internal hostnames, stack traces, SQL, or user-existence information.
- The HTTP status is authoritative; clients must not infer status from message text.
- Unknown error codes map to the generic frontend error.

## 7. Internal User Management integration

The Authentication Service calls an internal credential-verification operation. The exact internal endpoint is agreed with the User Management owner; it is not exposed to web/mobile clients.

Illustrative request:

```json
{
  "username": "jane.doe",
  "password": "provided-at-runtime",
  "correlationId": "4c2a..."
}
```

Illustrative response:

```json
{
  "userId": "USR-100245",
  "credentialValid": true,
  "accountStatus": "ACTIVE"
}
```

The User Management Service remains the authority for credential verification and account status. It must not return the password verifier to the client. Internal transport, authentication, timeout, and secret-handling requirements are defined in TDD-AUTH-001 §3.3 and §8.

## 8. API flow

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as Web/Mobile
    participant GW as API Gateway
    participant AUTH as Authentication Service
    participant UM as User Management
    participant DB as PostgreSQL
    participant OUT as Outbox Publisher
    participant K as Kafka

    User->>FE: Enter username/password
    FE->>GW: POST /auth/login
    GW->>AUTH: Forward request + correlation ID
    AUTH->>AUTH: Validate request and attempt policy
    AUTH->>UM: Verify credentials and account status
    UM-->>AUTH: Verification result
    alt Not eligible
        AUTH-->>FE: 401 AUTH-FAILED
    else Eligible
        AUTH->>DB: Transaction: session + refresh hash + outbox
        DB-->>AUTH: Commit
        AUTH-->>FE: 200 tokens + session
        OUT->>DB: Read pending outbox
        OUT->>K: Publish USER_LOGGED_IN
        OUT->>DB: Mark published
    end
```

## 9. Related documents

- Business meaning and rules: [BR-AUTH-001](01-business-requirements.md)
- Field transformation: [MAP-AUTH-001](03-api-field-and-business-mapping.md)
- Frontend error behavior: [ERR-AUTH-001](04-frontend-api-error-mapping.md)
- DB/Redis/Kafka mapping: [DATA-AUTH-001](05-data-and-kafka-mapping.md)
- Technical implementation: [TDD-AUTH-001](06-technical-design.md)
- Backlog acceptance criteria: [BKL-AUTH-001](07-delivery-backlog.md)
