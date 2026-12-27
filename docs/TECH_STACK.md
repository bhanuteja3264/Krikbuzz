# Technology stack

**Status:** selected design, not implemented. Choose current supported versions during implementation and lock them in the repository.

| Area | Choice | Reason |
| --- | --- | --- |
| Frontend | React, Vite, TypeScript | Mobile-first interactive UI; shared language and types with the backend. |
| Styling | Tailwind CSS and accessible UI primitives | Consistent responsive design with attention to keyboard and screen-reader use. |
| API | Node.js, Fastify, TypeScript | Lightweight typed HTTP service for the required endpoints and admin features. |
| Realtime | Native WebSocket protocol via `ws` | Directly supports the required `/ws` contract without a Socket.IO protocol mismatch. |
| Database | PostgreSQL and Prisma | Transactions, unique constraints and durable ball history; typed queries and migrations. |
| Cache / fan-out | Redis | Shared latest snapshots, cross-instance pub/sub and rate limiting. Pub/sub is not persistent history. |
| Authentication | Amazon Cognito in Mumbai (`ap-south-1`) | Fastify handles email/password and Google federation, validates Cognito access tokens and reads application permissions from PostgreSQL. See [development setup](AUTH_SETUP.md). |
| AI | Amazon Bedrock, low-cost Nova model | AWS integration for commentary, question phrasing and moderation; confirm access, pricing and region for the selected model. |
| Tests | Vitest, HTTP contract tests, Playwright, k6 | Domain logic, public contract, accessible user workflows and realistic WebSocket load. |
| Deployment | Docker; AWS EC2 for an affordable initial candidate; ECS, managed PostgreSQL and ElastiCache as scale warrants | Same application model locally and on AWS. Choose actual services only after pricing and load validation. |
| Delivery / operations | GitHub Actions, CloudWatch, AWS Secrets Manager | Automated checks, operational visibility and managed secrets; deployment workflow remains to be built. |

## Budget and scaling

The ₹2,000 budget is a planning constraint, not a guarantee. Always-on compute, database, Redis, storage, network traffic, AI and provider calls can each cost money. AWS free-tier eligibility and service availability depend on the account, region and remaining credits. Build a usage estimate and configure billing alerts before deployment; alerts alone do not stop spending. Apply application-level AI quotas and graceful fallback.

100,000 concurrent fans is a **future target**, not a verified capacity or a promise within the MVP budget. Use a representative load test, measure message delivery and reconnect bursts, and size infrastructure before claiming it is supported.
