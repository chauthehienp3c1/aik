# BKL-AUTH-001 – Authentication Service Delivery Backlog

| Attribute | Value |
|---|---|
| Product Owner | Digital Channels |
| BA | Authentication workstream |
| Solution Designer | Platform Architecture |
| Delivery team | Authentication Service |
| Source requirement | [BR-AUTH-001](01-business-requirements.md) |
| API contract | [API-AUTH-001](02-rest-api-and-business-processing.md) |
| Field mapping | [MAP-AUTH-001](03-api-field-and-business-mapping.md) |
| Frontend errors | [ERR-AUTH-001](04-frontend-api-error-mapping.md) |
| Data/event mapping | [DATA-AUTH-001](05-data-and-kafka-mapping.md) |
| Technical design | [TDD-AUTH-001](06-technical-design.md) |

> IDs below are illustrative sample IDs; tracker IDs come from the project. Create the items in the team's own tracker and set the real parent/child links. This backlog states the behaviour to deliver and points to the documents that define it; it does not restate them. Business rules are in BR-AUTH-001, the decisions still open are DEC-01 to DEC-06 in BR-AUTH-001 §10, and Definition of Ready is in the [decomposition approach](../backlog-decomposition/01-decomposition-approach.md) §10.

## 1. Hierarchy

```mermaid
flowchart TD
    E["EPIC AUTH-100<br/>Provide secure user login"]
    F1["FEATURE AUTH-110<br/>Authenticate a user"]
    F2["FEATURE AUTH-120<br/>Maintain the user's login session"]
    F3["FEATURE AUTH-130<br/>Record and publish authentication activity"]
    S111["AUTH-111 Submit login details"]
    S112["AUTH-112 Verify credentials and account status"]
    S113["AUTH-113 Return login result and tokens"]
    S114["AUTH-114 Lock login after repeated failures"]
    S121["AUTH-121 Refresh an active session"]
    S122["AUTH-122 Log out from current session"]
    S131["AUTH-131 Record login and logout events"]
    S132["AUTH-132 Publish authentication events"]

    E --> F1
    E --> F2
    E --> F3
    F1 --> S111
    F1 --> S112
    F1 --> S113
    F1 --> S114
    F2 --> S121
    F2 --> S122
    F3 --> S131
    F3 --> S132
```

Not split into separate Stories: one per endpoint, field or error code; one for the User Management integration (it is part of AUTH-112); one for unit tests or exception handling (each Story owns its tests and failure behaviour).

## 2. Epic AUTH-100 – Provide secure user login

**Business owner:** Digital Channels Product Owner · **Status:** Defined (sample)

An eligible user can sign in, keep the session alive and log out. An unsuccessful login grants no access and does not reveal whether the username exists.

**In:** login, credential and account eligibility check, failed-attempt lockout, token issuance and refresh, current-session logout, login and logout event publication.
**Out:** registration, password reset, MFA enrollment, role administration, payment authorization, administrative logout-all.

**References**
- Requirement: BR-AUTH-001 §3, §6–§9
- Design: TDD-AUTH-001 §2–§3, §5–§8
- Open decisions that block release: DEC-01, DEC-02, DEC-03, DEC-04 (BR-AUTH-001 §10)
- External: User Management credential-verification contract, API Gateway routes and service identity, PostgreSQL, Redis and Kafka environments, audit and notification consumer ownership

## 3. Feature AUTH-110 – Authenticate a user

**Parent:** AUTH-100

A customer or operations user signs in with username and password, and only an eligible user gets a session and tokens.

**References**
- Requirement: BR-AUTH-001.01 to .05
- API: API-AUTH-001 §3
- Design: TDD-AUTH-001 §3.1 to §3.3, §6

### Story AUTH-111 – Submit login details

**Parent Feature:** AUTH-110 · **Priority:** Must

As a customer or bank operations user, I want to submit my username and password, so that the bank can verify who I am.

**Acceptance criteria**

- **AC-111-01 – Valid request is accepted.** Given a username and a password that satisfy the validation rules, when the application submits the login request, then the service continues to credential verification (AUTH-112).
- **AC-111-02 – Missing or malformed input is rejected.** Given the request has no username, has no password, or is not valid JSON, when the service validates it, then it returns 400 `REQ-INVALID` and does not call User Management.
- **AC-111-03 – Password is not exposed.** Given a login request, when the service writes logs or traces, then the password is absent or masked.

**References**
- Requirement: BR-AUTH-001.01, .10
- API and mapping: API-AUTH-001 §3.1; MAP-AUTH-001 §2, §8
- Errors: ERR-AUTH-001 §2 (`REQ-INVALID`)
- Design: TDD-AUTH-001 §3.2 (step 1), §10.1

**QE notes:** cover empty values and unsupported content type; inspect logs for the password.

### Story AUTH-112 – Verify credentials and account status

**Parent Feature:** AUTH-110 · **Priority:** Must · **Depends on:** AUTH-111

As a user attempting to sign in, I want my credentials and account status verified by the authoritative service, so that only an eligible user gets in.

**Acceptance criteria**

- **AC-112-01 – Eligible user is authenticated.** Given an active account and the correct password, when the service verifies the credentials, then authentication succeeds and processing continues to AUTH-113.
- **AC-112-02 – Every unsuccessful verification gives the same response.** Given the username is unknown, or the password is wrong, or the account is not eligible to authenticate, when the service processes the result, then it returns 401 `AUTH-FAILED` with the same status, code and message in all three cases, and creates no session or token.
- **AC-112-03 – User Management is unavailable.** Given User Management is unavailable or times out, when the service attempts verification, then it grants no access and returns 503 `AUTH-DEPENDENCY-UNAVAILABLE`.

**References**
- Requirement: BR-AUTH-001.02, .03; RULE-02, RULE-03; NFR-AUTH-04
- API and mapping: API-AUTH-001 §3.4, §7; MAP-AUTH-001 §3
- Errors: ERR-AUTH-001 §2 (`AUTH-FAILED`)
- Design: TDD-AUTH-001 §3.2 (steps 3 to 5), §3.3, §11

**QE notes:** compare the three public responses byte for byte apart from `correlationId` and `timestamp`; eligible-status values are DEC-04.

### Story AUTH-113 – Return login result and tokens

**Parent Feature:** AUTH-110 · **Priority:** Must · **Depends on:** AUTH-112

As a user who has authenticated, I want the login result and token information, so that I can use protected functions without sending my password with every request.

**Acceptance criteria**

- **AC-113-01 – Login response.** Given verification succeeded, when the session and token records commit, then the service returns 200 with the fields defined in API-AUTH-001 §3.3, and not before the commit.
- **AC-113-02 – State is stored without raw secrets.** Given a successful login, when the transaction commits, then an active session and the refresh-token HMAC hash are stored in PostgreSQL and the raw refresh token is not.
- **AC-113-03 – Persistence failure gives no success.** Given PostgreSQL cannot commit the session and token records, when the login completes, then the service returns 503 `AUTH-DEPENDENCY-UNAVAILABLE` and no usable token.
- **AC-113-04 – Lifetimes follow the approved values.** Given tokens are issued, when the response is built, then `expiresIn` and `refreshExpiresIn` equal the configured lifetimes (values TBC, DEC-02).
- **AC-113-05 – Raw tokens are not logged.** Given tokens are issued, when the service writes logs or traces, then no raw access or refresh token appears.

**References**
- Requirement: BR-AUTH-001.05, .10; RULE-06; NFR-AUTH-04
- API and mapping: API-AUTH-001 §3.2, §3.3; MAP-AUTH-001 §2 (response); DATA-AUTH-001 §2.1, §2.2
- Design: TDD-AUTH-001 §3.2 (steps 5 to 7), §5.2, §8, §12

**QE notes:** verify JWT signature, issuer, audience, expiry and `sid`; simulate a database failure.

### Story AUTH-114 – Lock login after repeated failures

**Parent Feature:** AUTH-110 · **Priority:** Must · **Depends on:** AUTH-112

As the bank's security owner, I want repeated failed logins for a username to lock sign-in for a limited time, so that password guessing is slowed down.

**Acceptance criteria**

- **AC-114-01 – Failures are counted.** Given a login fails because the username is unknown, the password is wrong or the account is not eligible, when the response is returned, then the failed-attempt count for that username increases by one.
- **AC-114-02 – Login is refused while locked.** Given the failed-attempt count has reached the approved threshold, when a login request arrives, including one with the correct password, then the service returns the same 401 `AUTH-FAILED` response as a wrong password and creates no session or token.
- **AC-114-03 – The lock ends.** Given the approved lock duration has passed, when the user submits correct credentials, then login succeeds.
- **AC-114-04 – Success clears the count.** Given fewer failures than the threshold, when a login succeeds, then the failed-attempt count is reset.
- **AC-114-05 – An unavailable control fails closed.** Given the attempt-control store is unavailable, when a login request arrives, then the service returns 503 `AUTH-DEPENDENCY-UNAVAILABLE` and grants no access.

**References**
- Requirement: BR-AUTH-001.04, .03; RULE-04, RULE-05
- Open decision: DEC-01 (threshold, counting window and lock duration are TBC and owned by Security)
- API and mapping: API-AUTH-001 §3.4; MAP-AUTH-001 §3
- Data: DATA-AUTH-001 §3
- Design: TDD-AUTH-001 §3.2 (steps 2, 8), §6, §12

**QE notes:** run with the test configuration values; the lock response must not differ from a wrong-password response in any externally visible way.

## 4. Feature AUTH-120 – Maintain the user's login session

**Parent:** AUTH-100

A signed-in user can continue a session after the access token expires and can end the current session.

**References**
- Requirement: BR-AUTH-001.06 to .08
- API: API-AUTH-001 §4, §5
- Design: TDD-AUTH-001 §3.4 to §3.6

### Story AUTH-121 – Refresh an active session

**Parent Feature:** AUTH-120 · **Priority:** Must

As a user with an active session, I want to exchange my valid refresh token for a new token pair, so that I can keep working without signing in again.

**Acceptance criteria**

- **AC-121-01 – Valid token is rotated.** Given a refresh token of an active session that is not expired, consumed or revoked, when the client submits it, then the service returns a new access token and refresh token and marks the old one consumed in the same transaction.
- **AC-121-02 – Unknown, expired or revoked token.** Given a refresh token that is unknown, expired or revoked, when the client submits it, then the service returns 401 `SESSION-INVALID` and issues no tokens.
- **AC-121-03 – Reuse is detected.** Given a refresh token that was already consumed, when it is submitted again, then the service revokes the token family and session, records a `REFRESH_TOKEN_REUSE_DETECTED` event, and returns 401 `SESSION-INVALID`.
- **AC-121-04 – Concurrent requests.** Given two requests with the same refresh token arrive together, when both are processed, then at most one rotates the token.
- **AC-121-05 – Database unavailable.** Given PostgreSQL is unavailable, when the client submits a refresh token, then the service returns 503 `AUTH-DEPENDENCY-UNAVAILABLE` and issues no replacement token.

**References**
- Requirement: BR-AUTH-001.06, .07; RULE-07, RULE-08
- API and mapping: API-AUTH-001 §4; MAP-AUTH-001 §4; DATA-AUTH-001 §2.2, §4.5
- Errors: ERR-AUTH-001 §2 (`SESSION-INVALID`)
- Design: TDD-AUTH-001 §3.4, §5.2, §11

**QE notes:** send two concurrent requests with the same token and assert one success at most; check that the client clears its tokens on `SESSION-INVALID`.

### Story AUTH-122 – Log out from the current session

**Parent Feature:** AUTH-120 · **Priority:** Must

As a signed-in user, I want to log out of my current session, so that it cannot be used to keep accessing the platform.

**Acceptance criteria**

- **AC-122-01 – Own session is revoked.** Given a valid access token and a session that belongs to that user, when the user logs out, then the session and its active refresh tokens are revoked and the service returns 204.
- **AC-122-02 – Another user's session is refused.** Given the session belongs to another user, when the request is submitted, then the service returns 403 `AUTH-SESSION-FORBIDDEN` and changes nothing.
- **AC-122-03 – Repeat is safe.** Given the session is already revoked, when logout is repeated, then the service returns 204 and does not reactivate the session.
- **AC-122-04 – Missing or invalid access token.** Given no valid access token, when logout is submitted, then the service returns 401 `AUTH-UNAUTHENTICATED`.

**References**
- Requirement: BR-AUTH-001.08; RULE-09, RULE-10
- API and mapping: API-AUTH-001 §5; MAP-AUTH-001 §5; DATA-AUTH-001 §2.1, §2.2
- Errors: ERR-AUTH-001 §2 (logout rows)
- Design: TDD-AUTH-001 §3.5, §5.2

**QE notes:** after logout, the old refresh token must be refused.

## 5. Feature AUTH-130 – Record and publish authentication activity

**Parent:** AUTH-100

Successful login and logout are available to audit and approved consumers, and the authentication response never waits for them.

**References**
- Requirement: BR-AUTH-001.09, .10
- Data: DATA-AUTH-001 §4, §5
- Design: TDD-AUTH-001 §5.2, §7

### Story AUTH-131 – Record login and logout events

**Parent Feature:** AUTH-130 · **Priority:** Must (consumers TBC, DEC-03) · **Depends on:** AUTH-113, AUTH-122

As the bank's audit capability, I want a record of each successful login and logout, so that authentication activity can be investigated.

**Acceptance criteria**

- **AC-131-01 – Login is recorded.** Given a login passes verification, when the session and token transaction commits, then a `USER_LOGGED_IN` outbox row with the fields in DATA-AUTH-001 §4.3 is committed in that same transaction.
- **AC-131-02 – Logout is recorded.** Given a logout revokes a session, when the transaction commits, then a `USER_LOGGED_OUT` outbox row with the fields in DATA-AUTH-001 §4.4 is committed in that same transaction.
- **AC-131-03 – Failure is not recorded as success.** Given a login fails, when the service finishes, then no `USER_LOGGED_IN` row exists for that attempt.
- **AC-131-04 – No secrets in the payload.** Given an event is stored, when its payload is inspected, then it contains no password, credential verifier, raw access token or raw refresh token.

**References**
- Requirement: BR-AUTH-001.09, .10; RULE-11, RULE-12
- Data: DATA-AUTH-001 §2.3, §4.2 to §4.4
- Design: TDD-AUTH-001 §3.1, §3.5, §5.2, §7.1

### Story AUTH-132 – Publish authentication events

**Parent Feature:** AUTH-130 · **Priority:** Must (consumers TBC, DEC-03) · **Depends on:** AUTH-131

As an audit or notification service, I want authentication events on the agreed Kafka topics, so that I can process them without taking part in the login request.

**Acceptance criteria**

- **AC-132-01 – Pending events are published.** Given an outbox row is pending, when the publisher processes it, then it publishes to the topic in DATA-AUTH-001 §4.1 and marks the row published only after the broker acknowledges.
- **AC-132-02 – Kafka outage loses nothing.** Given Kafka is unavailable, when the publisher tries, then the row stays pending and is retried when Kafka returns.
- **AC-132-03 – Duplicates can be recognised.** Given an event may be delivered more than once, when a consumer receives it, then it carries a stable `eventId` for deduplication.

**References**
- Requirement: BR-AUTH-001.09; NFR-AUTH-04
- Data: DATA-AUTH-001 §4.1, §4.2, §5
- Design: TDD-AUTH-001 §7.2, §11

## 6. Definition of Done

A Story is done when:
- every acceptance criterion passes and the evidence is attached to the work item;
- unit, integration and relevant contract tests pass;
- the API, mapping and design documents are updated if the implementation changed an agreed contract;
- security and logging checks pass where the Story touches them;
- no critical defect is open without formal acceptance, and monitoring and operational impact are addressed.

## 7. Traceability

| Requirement | Story | API / mapping | Design |
|---|---|---|---|
| BR-AUTH-001.01 | AUTH-111 | API §3.1; MAP §2 | TDD §3.2 |
| BR-AUTH-001.02 | AUTH-112 | API §3.4; MAP §3 | TDD §3.2, §3.3 |
| BR-AUTH-001.03 | AUTH-112, AUTH-114 | API §3.4; MAP §3 | TDD §3.2, §3.3 |
| BR-AUTH-001.04 | AUTH-114 | MAP §3; DATA §3 | TDD §3.2, §6 |
| BR-AUTH-001.05 | AUTH-113 | API §3.3; MAP §2; DATA §2 | TDD §3.2, §5.2 |
| BR-AUTH-001.06, .07 | AUTH-121 | API §4; MAP §4; DATA §2.2 | TDD §3.4, §5.2 |
| BR-AUTH-001.08 | AUTH-122 | API §5; MAP §5 | TDD §3.5 |
| BR-AUTH-001.09 | AUTH-131, AUTH-132 | DATA §4, §5 | TDD §7 |
| BR-AUTH-001.10 | AUTH-111, AUTH-113, AUTH-131 | MAP §8; DATA §4 | TDD §8, §10.1 |
| NFR-AUTH-04 | AUTH-112, AUTH-113, AUTH-114, AUTH-132 | API §3.4 | TDD §11 |
