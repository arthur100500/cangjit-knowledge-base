# Defer JIT local-finalizer removal

## Decision

Remove the JIT's `LocalFinalizers` manager and `LocalFinalizerFrontier` analysis from the compilation pipeline. Do not emit JIT calls to `CJ_MCC_RemoveLocalFinalizer` at object last-use sites or on control-flow edges. Preserve local-region object allocation, `CJ_MCC_AddLocalFinalizer` registration, and local-region start/end handling.

## Rationale

The JIT's frontier cleanup is not needed to register finalizable local objects; it advances removal from the registry to the object's last-use frontier. Deferring removal simplifies the current JIT control-flow pipeline while retaining runtime registration and region lifecycle handling.

## Tradeoff

Finalization may be delayed until local-region end, and registered objects may be retained longer. This is a deliberate MVP limitation, not behavior equivalent to last-use cleanup or native lifetime parity. The JIT sources declare `EndLocalRegion` but do not define its runtime semantics; confirm runtime region-end processing before relying on delayed cleanup as a complete finalization guarantee.

## Alternatives considered

- Keep edge- and expression-specific removal: preserves earlier finalization but retains frontier analysis, cleanup stubs, and exceptional-edge plumbing.
- Remove only the analysis but keep manager: leaves an unused partial subsystem and no useful last-use sites.
- Remove registration too: rejected because it would not preserve local-finalizer lifecycle behavior.
