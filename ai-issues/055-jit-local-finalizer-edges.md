# [CLOSED] JIT local-finalizer frontier verification deferred

The JIT local-finalizer frontier and its early removal calls were removed; exceptional-edge and escaped-address frontier tests no longer apply to the current pipeline. The current decision preserves runtime registration and defers removal to local-region lifecycle handling; see `arch/jit-local-finalizer-deferral.md`.

Closed: The JIT frontier was removed rather than further tested; runtime region-end processing remains unverified in the inspected JIT sources.

