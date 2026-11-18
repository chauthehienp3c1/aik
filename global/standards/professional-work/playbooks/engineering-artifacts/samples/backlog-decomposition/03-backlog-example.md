# Worked decomposition of the login flow

How the login part of the [authentication document pack](../authentication-document-pack/00-README-and-document-index.md) became Features and Stories. The resulting ticket text is [BKL-AUTH-001](../authentication-document-pack/07-delivery-backlog.md); it is not repeated here. IDs are illustrative.

## 1. The flow being delivered

From [BR-AUTH-001](../authentication-document-pack/01-business-requirements.md) §5: the user submits a username and password; the service validates the request and the lockout state; User Management verifies the credentials and account status; an eligible user gets a session and tokens, anyone else gets the generic `AUTH-FAILED` response; a successful login is recorded for downstream consumers.

The API, PostgreSQL, Redis, JWT and Kafka are design elements that deliver this behaviour. None of them is a Feature.

## 2. Decisions

| Candidate | Decision | Reason |
|---|---|---|
| Feature "Accept and validate login request" | Merged into AUTH-110; its Story is AUTH-111 | It would hold one Story and has no outcome of its own |
| Feature "Issue authentication token" | Merged into AUTH-110; its Story is AUTH-113 | Same: one Story, no separate capability |
| Stories "Authenticate active user" and "Reject locked or disabled account" | One Story, AUTH-112, for credentials and account status | Wrong password, unknown username and ineligible account are one behaviour with one external response (`AUTH-FAILED`) |
| Lockout after repeated failures | Separate Story, AUTH-114 | Its own policy, configuration and open decision (DEC-01), and it needs the attempt-control store |
| Refresh and logout | Two Stories under AUTH-120 | One capability, two acceptance boundaries |
| Recording an event and publishing it | Two Stories under AUTH-130 | Recording happens inside the login transaction; publishing is a separate component with its own failure behaviour |

## 3. Not made into separate Stories

- One Story per request or response field.
- One Story per error code. The codes in [ERR-AUTH-001](../authentication-document-pack/04-frontend-api-error-mapping.md) are named in the criteria that return them.
- One Story per database table or Kafka field.
- Stories for controller, service, repository or mapper.
- A Story called "write unit tests" or "handle exceptions": each Story owns its tests and its failure behaviour.

## 4. Writing a criterion against the sources

Weak, because QE cannot tell which response is meant:

> Then the service returns the agreed validation error response.

Better, naming the code the API contract defines:

> Given the request has no username, when the service validates it, then it returns 400 `REQ-INVALID` and does not call User Management.

Where several causes share one outcome, one criterion lists them (AC-112-02) instead of one criterion per cause.

## 5. Coverage check

Every requirement `BR-AUTH-001.01` to `.10` has a Story, shown in the matrix in [BKL-AUTH-001 §7](../authentication-document-pack/07-delivery-backlog.md). `BR-AUTH-001.04` (lockout) needs its own delivery path, which is why AUTH-114 exists.
