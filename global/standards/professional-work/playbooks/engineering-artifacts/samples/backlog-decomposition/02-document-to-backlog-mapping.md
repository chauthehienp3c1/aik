# Source-document to backlog mapping

How a documentation set maps into the backlog without turning every document section into a ticket. IDs and sections below are those of the [authentication document pack](../authentication-document-pack/00-README-and-document-index.md).

## 1. Source documents and what the backlog takes from them

| Source document | What it owns | Backlog references it from |
|---|---|---|
| Business requirements (`BR-AUTH-001`) | Actors, business goals, rules, scope, priority | Epic, Feature and Story references |
| REST API and processing (`API-AUTH-001`) | Endpoint behaviour, sequence, validation order, responses | Stories implementing the API flow |
| Field mapping (`MAP-AUTH-001`) | Field names, formats, transformations, mandatory and optional rules | Stories that consume or return those fields |
| Frontend error mapping (`ERR-AUTH-001`) | Error codes and the user-facing behaviour | Stories that return or display those errors |
| Data and Kafka mapping (`DATA-AUTH-001`) | Tables, ownership, event schema, topic, key, publish conditions | Stories that persist or publish the data |
| Technical design (`TDD-AUTH-001`) | Components, sequence, transactions, security, resilience, operations | Feature and Story design references and tasks |

## 2. Traceability matrix (excerpt)

The full matrix is in [BKL-AUTH-001 §7](../authentication-document-pack/07-delivery-backlog.md). The excerpt shows the shape.

| Requirement | Rule | Story |
|---|---|---|
| BR-AUTH-001.01 | Username and password are submitted and validated before any dependency call | AUTH-111 |
| BR-AUTH-001.02 | Only an eligible user is authenticated | AUTH-112 |
| BR-AUTH-001.03 | Every unsuccessful result, including a lock, is the generic `AUTH-FAILED` | AUTH-112, AUTH-114 |
| BR-AUTH-001.04 | Repeated failures lock login for a period (values TBC, DEC-01) | AUTH-114 |
| BR-AUTH-001.05 | Session and tokens are issued after the durable commit | AUTH-113 |
| BR-AUTH-001.09 | Login and logout events are recorded and published | AUTH-131, AUTH-132 |

## 3. Capability breakdown

```mermaid
flowchart TD
 E[EPIC AUTH-100<br/>Provide secure user login]
 E --> F1[FEATURE AUTH-110<br/>Authenticate a user]
 E --> F2[FEATURE AUTH-120<br/>Maintain the user's login session]
 E --> F3[FEATURE AUTH-130<br/>Record and publish authentication activity]
 F1 --> S1[AUTH-111 Submit login details]
 F1 --> S2[AUTH-112 Verify credentials and account status]
 F1 --> S3[AUTH-113 Return login result and tokens]
 F1 --> S4[AUTH-114 Lock login after repeated failures]
 F2 --> S5[AUTH-121 Refresh an active session]
 F2 --> S6[AUTH-122 Log out from current session]
 F3 --> S7[AUTH-131 Record login and logout events]
 F3 --> S8[AUTH-132 Publish authentication events]
```

This is one reasonable split. A smaller service could fold AUTH-130 into AUTH-110 if the team cannot plan or deliver them separately.

## 4. Story or reference

| Information | In the Story? | Where it lives |
|---|---|---|
| User or system behaviour | Yes, concise | Requirement, in full |
| Key acceptance scenarios | Yes | Requirement, for the business rules |
| Full API field mapping | No; link the section | Field mapping |
| Full error code catalogue | No; name the codes that apply | Error mapping |
| Full database schema | No; link the table | Data mapping |
| Kafka topic and event schema | Event name and condition, plus link | Data mapping |
| Sequence diagram | Link it; include one only if it explains the ticket boundary | Technical design |
| Implementation breakdown | Tasks under the Story | Technical design may explain the approach |
| Test evidence | Link or attach to the work item's test result | QE artefacts |

## 5. Change impact

When a requirement or mapping changes, use the matrix to find the affected Stories, assess scope, estimate and test impact, update the source document, then update the backlog references and criteria and review with Dev and QE. When a Story changes, update the source document only if the agreed requirement or design changed. Do not let a backlog item become the only place an important system rule exists.
