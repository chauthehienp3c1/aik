# Authentication Service – Traditional Delivery Document Set

**System:** Banking Payment Platform  
**Service:** Authentication Service (`auth-service`)  
**Document set version:** 1.0  
**Status:** Illustrative sample – not production approved

## Purpose

This pack shows how a traditional PO, BA, Solution Designer, Technical Lead, Developer, and QE can work from one consistent set of linked documents. Each document has a defined purpose; business requirements are not repeated in the TDD, and field-level mappings are not buried in backlog item descriptions.

## Document register

| ID | File | Owner / purpose |
|---|---|---|
| DOC-00 | `00-README-and-document-index.md` | Document register, conventions, navigation |
| BR-AUTH-001 | `01-business-requirements.md` | PO/BA: business need, scope, rules, requirements, acceptance |
| API-AUTH-001 | `02-rest-api-and-business-processing.md` | BA + Solution Designer: REST contract and business processing |
| MAP-AUTH-001 | `03-api-field-and-business-mapping.md` | BA: source/target fields, transformations, validation, domain mapping |
| ERR-AUTH-001 | `04-frontend-api-error-mapping.md` | BA + UX/API team: service errors to web/mobile behavior |
| DATA-AUTH-001 | `05-data-and-kafka-mapping.md` | Data/integration designer: PostgreSQL, Redis, Kafka mapping |
| TDD-AUTH-001 | `06-technical-design.md` | Solution Designer/Tech Lead: architecture and implementation design |
| BKL-AUTH-001 | `07-delivery-backlog.md` | PO/BA: Epic, Features, Stories, acceptance criteria and traceability |

## Reading order

```mermaid
flowchart TD
    BR["BR-AUTH-001<br/>Business Requirements"]
    API["API-AUTH-001<br/>REST API & Business Processing"]
    MAP["MAP-AUTH-001<br/>Field & Business Mapping"]
    ERR["ERR-AUTH-001<br/>Frontend Error Mapping"]
    DATA["DATA-AUTH-001<br/>Data & Kafka Mapping"]
    TDD["TDD-AUTH-001<br/>Technical Detailed Design"]
    BKL["BKL-AUTH-001<br/>Delivery backlog"]

    BR --> API
    API --> MAP
    API --> ERR
    MAP --> DATA
    BR --> TDD
    API --> TDD
    MAP --> TDD
    ERR --> TDD
    DATA --> TDD
    BR --> BKL
    API --> BKL
    MAP --> BKL
    ERR --> BKL
    DATA --> BKL
    TDD --> BKL
```

## Document control and change rule

- The requirement ID is stable; revisions are recorded in the document's revision history.
- The API contract is the authority for endpoint paths, request/response schemas, and HTTP status codes.
- The mapping documents are the authority for field-level transformation and error-to-UI mapping.
- The TDD is the authority for component responsibilities, sequence, persistence, transaction, retry, and deployment design.
- Backlog items link to these documents and state the behavior to be delivered. The backlog does not replace them.
- If a design change changes business behavior, the PO/BA updates the requirement and the backlog acceptance criteria before implementation proceeds.
- If a field or API contract changes, update the API and mapping documents together, then assess impacted Stories and consumers.

## ID scheme

| Kind | Form | Example |
|---|---|---|
| Document | `<TYPE>-AUTH-001` | `BR-AUTH-001`, `TDD-AUTH-001` |
| Requirement | `BR-AUTH-001.<nn>` | `BR-AUTH-001.04` |
| Backlog Epic, Feature, Story | `AUTH-100`, `AUTH-1<n>0`, `AUTH-1<n><m>` | `AUTH-100`, `AUTH-110`, `AUTH-114` |
| Acceptance criterion | `AC-<story>-<nn>` | `AC-114-02` |
| API error code | Named, not numbered | `AUTH-FAILED`, `REQ-INVALID` |

## Common assumptions used throughout this sample

| Item | Sample decision |
|---|---|
| Client channels | Web and mobile |
| Login identifier | Username |
| Credential authority | User Management Service |
| Authentication API | REST/JSON over HTTPS |
| Access token | Signed JWT, 15-minute lifetime (illustrative) |
| Refresh token | Opaque random value, 30-day lifetime (illustrative), rotated on use |
| Durable store | PostgreSQL |
| Temporary security counter | Redis |
| Event transport | Kafka |
| Event reliability | Transactional outbox, at-least-once publication |
| Time standard | UTC, ISO-8601 in APIs/events |
| External login failure | Generic response; do not disclose unknown username vs wrong password vs ineligible account |

The example lifetimes and operational thresholds require Security and Product approval before production use.

## Cross-document links

- [Business Requirements](01-business-requirements.md)
- [REST API and Business Processing](02-rest-api-and-business-processing.md)
- [API Field and Business Mapping](03-api-field-and-business-mapping.md)
- [Frontend API Error Mapping](04-frontend-api-error-mapping.md)
- [Data and Kafka Mapping](05-data-and-kafka-mapping.md)
- [Traditional Technical Detailed Design](06-technical-design.md)
- [Delivery backlog](07-delivery-backlog.md)
