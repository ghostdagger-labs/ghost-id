# ADR 0004: Identity experience ownership

Status: Accepted

GhostID's existing flows provide the security gates and controllers, but every consuming application previously coordinated acquisition, selection, unlock, setup, management, and linking. This duplicated state and made standalone host exits ambiguous.

The core client now creates a framework-neutral experience coordinator. It retains the original intent through prerequisites, owns child lifetimes and navigation, validates typed outcomes, and exposes sanitized snapshots. Vue's standard experience and custom-markup composable share that coordinator and borrow its controllers. Existing standalone APIs retain their ownership defaults and legacy exit events.

The application owns placement, routes, dialogs, focus containment/restoration, and application pages. A mounted experience represents one fixed request; a fresh instance requests another outcome. Closing it clears transient flows without disposing or locking the client. Provider/application ownership and configured locking policies remain authoritative.

A per-client lease prevents two coordinated journeys from competing for selection. Separate clients support Pairing Lab. Result screens remain until acknowledged; unlock completes directly after validating active/unlocked state. Switching does not lock merely by opening the picker. Explicit targets cannot silently be replaced. Linking is capability-aware and retains its authenticated import acknowledgement.

This is additive coordination over existing flows, without new identity functionality, protocol changes, or storage migration. Theme and content updates remain independent of flow lifetime. Public-export consumer checks protect the documented integration.
