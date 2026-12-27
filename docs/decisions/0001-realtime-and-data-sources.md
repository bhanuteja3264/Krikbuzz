# ADR-0001: Durable event replay and replaceable cricket sources

## Status

Accepted as a design direction; implementation is pending.

## Context

The assignment requires a perpetual simulated match, sub-second server fan-out and ordered replay. External cricket providers differ in coverage, freshness, rights and event detail. A provider snapshot can omit individual balls, and Redis pub/sub does not retain a durable history.

## Decision

Store sequenced match events in PostgreSQL and publish committed events via a transactional outbox. Use Redis for fan-out and snapshots. Implement independently selectable adapters for the simulator and real providers, preserving source provenance. Proposed real-provider order: RapidAPI Cricbuzz, CricAPI, SportScore. Confirm provider terms and capabilities before public use. Display SportScore attribution as required by its terms.

## Alternatives considered

- **Browser-only simulation:** simple but cannot guarantee a shared match or reliable replay.
- **Redis pub/sub as the only history:** fast but cannot recover events missed during disconnection.
- **One tightly coupled provider:** less initial integration work but makes outages, cost and later replacement harder to manage.

## Consequences

Transactional writes, outbox processing and replay add complexity but make recovery and consistent ordering possible. Provider fallback still requires reconciliation; an adapter does not guarantee identical events or legal rights. Performance and 100,000-fan capacity must be measured, not inferred from the architecture.
