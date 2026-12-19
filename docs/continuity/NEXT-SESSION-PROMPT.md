# Next session pointer (updated 19 Dec 2026)
The older work lists and checkpoints that were here are retired. Read the current records in this order:
1. [V10-STATUS-20261218.md](V10-STATUS-20261218.md): gap list, task register, 19 Dec checkpoint.
2. [BLOCKERS.md](BLOCKERS.md): current gate list.
3. [DECISION-LOG.md](DECISION-LOG.md): owner decisions, including the 19 Dec alarm removal and build-trigger decision.
4. [FINOPS-20261215.md](FINOPS-20261215.md) and [PRODUCT-STATUS.json](PRODUCT-STATUS.json).
Facts older notes may contradict: 77 CloudWatch alarms remain, all OK (46 removed by the owner on 19 Dec; the repo scripts no longer define them; backup path in DECISION-LOG.md). Magic Checkout is removed (#3563, #3564). Standard Checkout is used for all purchases. Custom Checkout is behind a server flag that is OFF (#3567). Accepted exceptions (root and non-root access, credential rotation, history rewrite) stay owner decisions; do not reopen them.
Repository: wecare-digital/wecare-digital, branch wecare.digital. Account 775261844268, region us-east-1. Verify live state before any mutation. Update existing records instead of creating new audit documents.

## V13 pointer, 19 Dec 2026
Start from [V13-MASTER-REGISTER-20261219.md](V13-MASTER-REGISTER-20261219.md). Next actions: obtain the V10 file, V9 directive and 37-item matrix (A10); retry the billing read; resolve approvals A1 to A13 once with the owner. Do not make AWS writes, captures, refunds or replays without owner approval.
