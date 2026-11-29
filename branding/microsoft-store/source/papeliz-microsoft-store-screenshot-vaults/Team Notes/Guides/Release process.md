---
tags: [guide, website]
---
# Release process

Every change to the website goes through the same four steps.

```mermaid
flowchart LR
  A[Draft] --> B{Review}
  B -->|Approved| C[Staging]
  C --> D[Live]
  B -.->|Changes needed| A
```

## Who does what

| Step | Team | Usual time |
| --- | --- | --- |
| Draft | Content | 1–2 days |
| Review | Design | Same day |
| Staging | Engineering | 1 hour |
| Live | Engineering | 15 minutes |

Launch day itself follows the [[Launch checklist]].
