# JIT compile diagnostics and pointer deduction

Decision: Keep `FunctionContext::GetValueLocation`'s one-argument API and update its callers; use `auto` where pointer type is already part of the initializer's deduced type; preserve existing function signatures.

The `GetValueLocation` lookup reports missing value allocation through the existing JIT invariant rather than a per-call `JitFailureKind` argument. Width values returned by `TypeUtils::TypeWidth` should retain their native size type to avoid narrowing. Pointer declarations should rely on `auto` deduction instead of spelling a pointer declarator separately.

Alternatives considered: adding a second `GetValueLocation` overload or changing its signature, which would broaden the API; explicit pointer spellings, which duplicate the initializer's type. The existing one-argument API and deduction preserve the intended interfaces and reduce duplicated type information.

Callers rely on that invariant and do not test whether `GetValueLocation` returned null. Checks for independent failures, including invalid values or types, non-stack locations, unresolved symbols, and failed emission, remain at their call sites.
