---
"@ghostid/core": minor
"@ghostid/vue": minor
"@ghostid/ui-contract": minor
"@ghostid/theme-ghost": patch
"@ghostid/theme-orrery": patch
---

Add `client.createExperience`, `client.capabilities.linking`, `GhostIdExperience`, and `useGhostIdExperience` to coordinate existing identity flows. Add per-client experience leases (`EXPERIENCE_BUSY`), typed outcomes, borrowed-controller bindings, retryable initialization, and capability-aware entry controls. Default create factories now honor the client word count.

Ledger Desk and both Pairing Lab panes use the standard experience. Opening the identity picker no longer locks the current session; selecting another identity preserves the vault's existing switching behavior. Updated guides show runnable public-export integrations. Standalone APIs remain supported; no storage or pairing-protocol migration is required.
