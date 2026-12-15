# Decision log

| Date | Decision | Basis |
|---|---|---|
| 2026-12-14 | Public Orders/GetKosh/UdyamBids indexed; customer data remains private | Owner |
| 2026-12-14 | No historical URL registry or individual old-path crawl; generic 404-to-Home | Owner |
| 2026-12-14 | Retire SMS egress, preserve Sinch RCS | Owner |
| 2026-12-14 | Remove verified unnecessary objects, not unverified recovery/customer data | Cleanup scope; implementation safeguard |
| 2026-12-14 | Catalogue compatibility GET uses staff-only native ProductsTable; no write alias | Prior implementation |
| 2026-12-14 | Dynamic posts/topics discoverable through Blog, not thousands of global menu entries | Prior implementation |
| 2026-12-14 | Public P0/P1 before workspace | Existing plan |
| 2026-12-14 | Include offline fixtures in release runner; distinguish mocked auth from live credentials | Implementation |
| 2026-12-15 | Do not retain generated QA screenshots in the active repository; regenerate on demand | Owner |
