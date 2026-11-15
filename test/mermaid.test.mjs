import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMermaid, checkBlock, diagramType } from '../engine/scripts/lib/mermaid.mjs';

test('extracts blocks with line numbers and notices an unclosed fence', () => {
  const body = 'text\n```mermaid\nflowchart LR\n  A --> B\n```\nmore\n```mermaid\nflowchart LR\n  A --> B\n';
  const b = extractMermaid(body, 10);
  assert.equal(b.length, 2);
  assert.equal(b[0].line, 11);
  assert.equal(b[0].closed, true);
  assert.equal(b[1].closed, false);
});

test('detects diagram types, including a leading config block and comments', () => {
  assert.equal(diagramType('flowchart TD\n A-->B').kind, 'flowchart');
  assert.equal(diagramType('graph LR\n A-->B').kind, 'flowchart');
  assert.equal(diagramType('%% hi\nsequenceDiagram\n A->>B: x').kind, 'sequence');
  assert.equal(diagramType('---\ntitle: T\n---\nstateDiagram-v2\n [*] --> A').kind, 'state');
  assert.equal(diagramType('erDiagram\n A ||--o{ B : has').kind, 'er');
  assert.equal(diagramType('pie\n "a": 1').kind, 'other');
  assert.equal(diagramType('hello world').kind, null);
});

test('counts nodes per diagram type', () => {
  assert.equal(checkBlock('flowchart LR\n  A[Start] --> B{Ok?}\n  B -->|yes| C((End))\n  B -- no --> D[(DB)]\n  classDef x fill:#fff').nodes, 4);
  assert.equal(checkBlock('flowchart LR\n  subgraph s[Group]\n    A --> B & C\n  end').nodes, 3);
  assert.equal(checkBlock('sequenceDiagram\n  participant U as User\n  U->>API: go\n  API-->>DB: q').nodes, 3);
  assert.equal(checkBlock('stateDiagram-v2\n  [*] --> a\n  a --> b\n  b --> [*]').nodes, 2);
  assert.equal(checkBlock('erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE : has').nodes, 3);
});

test('structural problems: empty, unknown type, unbalanced', () => {
  assert.match(checkBlock('flowchart LR').problems.join(), /no content/);
  assert.match(checkBlock('nonsense\n x').problems.join(), /unknown or missing/);
  assert.match(checkBlock('flowchart LR\n  A[Start --> B').problems.join(), /unbalanced/);
  assert.match(checkBlock('flowchart LR\n  subgraph s\n  A --> B').problems.join(), /subgraph/);
  assert.match(checkBlock('sequenceDiagram\n  alt x\n  A->>B: hi').problems.join(), /end/);
  assert.deepEqual(checkBlock('flowchart LR\n  A --> B').problems, []);
});
