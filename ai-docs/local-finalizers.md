Historical explanation of the JIT `LocalFinalizers` frontier, removed in favor of region-end cleanup deferral.

# What `LocalFinalizers` does

`LocalFinalizers` is a per-function x86-64 JIT code-generation component. It handles the *local-region finalizer registry*, not the object's finalizer body itself and not the whole local-region allocator. Its job is to remove a registered local object from the runtime's local-finalizer registry as soon as the JIT can prove that the object and its tracked aliases are no longer needed. This enables the runtime to finalize/reclaim it without waiting for the local region to end.

The manager is owned by `FunctionContext` (`src/JIT/X86_64/Compilers/Context/FunctionContext.h`, member `localFinalizers`), alongside liveness, register allocation, safepoint recording, and exception emission. The lifetime analysis is in `src/JIT/X86_64/RegisterAllocation/LocalFinalizerFrontier.{h,cpp}`; the manager maps that analysis to emitted machine-code cleanup calls in `src/JIT/X86_64/Compilers/Context/LocalFinalizers.{h,cpp}`.

## Why it exists

A local-region object with a finalizer is registered with the runtime when allocated. If the program stops using it before the region ends, keeping it in the registry unnecessarily delays its finalization. Conversely, removing it too early is incorrect: a later use, an alias, an object loaded from a stack slot, or a path that did not actually allocate the object could make cleanup invalid. The JIT therefore computes a control-flow-aware lifetime frontier and emits `CJ_MCC_RemoveLocalFinalizer` only on paths crossing that frontier.

The runtime API table (`src/JIT/Runtime/RuntimeFunctions.inc`) identifies `CJ_MCC_AddLocalFinalizer` and `CJ_MCC_RemoveLocalFinalizer`; it also distinguishes local object allocation (`CJ_MCC_NewLocalObject`) from ordinary/finalizable allocation. The JIT source shows how those APIs are used; their runtime implementation is not in the inspected JIT files.

## End-to-end sequence

1. **Allocation selects local-finalizer behavior.** In `Compilers/Expression/CompileObject.cpp`, allocation determines whether the class type is in a local region. For a finalizable class, `SelectAllocationFunction` selects `GetNewLocalObject()` when local and `GetNewFinalizer()` otherwise. After allocation, the result is stored, and if it is both local and finalizable, generated code calls the resolved `GetAddLocalFinalizer()` function with the object in `rdi`.
2. **Function setup analyzes potential cleanup.** `CompileFunction::Compile` calls `LocalFinalizers::Prepare()` before emitting the function body. `Prepare` walks the function's own CHIR blocks and expressions, considering `ALLOCATE` and `TRY_ALLOCATE` expressions. It proceeds only when the allocated type is a local-region class with a finalizer. For each such allocation it invokes `ComputeLocalFinalizerFrontier` with the function, allocation, shared liveness result, and value numeration.
3. **Frontier analysis projects liveness onto object representatives.** It follows direct reference-producing operations such as class static casts, indexed/named element references, and loads from trackable stack slots. For local slots it tracks the slot's supported address derivations and loads; debug expressions do not count as runtime uses. If an escape or use shape cannot be safely followed, representative discovery fails conservatively and returns no early-cleanup sites, leaving the object registered until region end rather than guessing.
4. **Analysis accounts for CFG and registration.** It forms predecessor/successor relationships from liveness's block list and restricts analysis to blocks reachable from function entry. It tracks whether registration is available on every incoming path. For `TRY_ALLOCATE`, the error edge out of the allocation block is explicitly considered unregistered. Thus a cleanup site cannot remove a finalizer for an object whose allocation failed.
5. **Analysis finds the frontier.** For each reachable block, it asks whether any tracked representative is live at a successor's entry. If one successor has no live representative, it may add an edge cleanup for that exact successor edge. If no successor is live, it finds the last expression in the block that uses/defines a representative after allocation: cleanup can be inserted immediately after that expression, or on outgoing edges if the last activity is the terminator. A block beyond the allocation is ignored until registration is known to have occurred.
6. **Manager records and emits cleanup.** A site after an expression is stored in `finalizersAfter`; an edge site is grouped by predecessor/successor, with a dedicated assembler label. During block code generation, `EmitAfter(current, next)` emits any scheduled removals after the current expression. For control-flow transfers, `GetEdgeLabel(successor)` returns the cleanup label when the current block-to-successor edge needs cleanup; otherwise it returns the ordinary block label. `EmitEdges()` binds each cleanup label after normal function code, emits removals, then jumps to the real successor block.
7. **Exception paths participate.** Normal expression compilers route control transfers through `GetEdgeLabel`. `ExceptionLandingEmitter::Emit` records exception metadata, restores the stack pointer to the frame, and jumps to the landing-pad edge label through the same manager. A cleanup can therefore be attached to an exceptional predecessor/successor edge, not just a normal branch. The frontier header explicitly requires edge sites—including exceptional edges—to be emitted only on that particular edge.

## Machine-code cleanup details

`EmitRemovals(objects, next)` returns immediately for an empty list. Otherwise it resolves `CJ_MCC_RemoveLocalFinalizer`, loads each object value into `rdi` and calls the runtime function indirectly through `r11`. It iterates the list in reverse insertion order. After each removal call it records a safepoint using `next` as the CHIR expression associated with the call, so GC/liveness metadata covers the generated runtime call. Failure to resolve the runtime symbol or load a value fails JIT compilation rather than silently omitting cleanup.

The use of `next` matters for a cleanup placed between CHIR expressions: the synthetic call occurs before the next expression executes, and the safepoint recorder needs a source expression at that point. Edge cleanup uses the first expression of the successor as that point. An empty successor block is treated as unsupported local-finalizer handling.

## Correctness boundaries and limitations

- It is specifically about *local-region classes with a finalizer*. Non-local finalizable objects and local objects without finalizers do not enter this analysis.
- It does not call the user finalizer directly. It calls the runtime's remove-from-local-finalizer-registry API.
- It computes earliest safe cleanup from liveness of tracked representatives; it does not infer arbitrary aliasing. Unknown escaped-address patterns conservatively produce no early removal sites.
- Cleanup must be edge-specific at merges: placing removal at a successor block entry could incorrectly remove on paths where an object remains live or was never registered. Dedicated edge labels preserve this distinction.
- `TRY_ALLOCATE` failure is a special case because no object was registered along that edge.
- The finalizer-analysis issue note (`ai-issues/055-jit-local-finalizer-edges.md`) records areas that were not fully exercised: failed-allocation merge behavior, throwing constructors/methods, shared landing pads, loop re-entry, escaped slot addresses, and finalizers that trigger GC. Treat these as known verification gaps, not as proven bugs.

## Main source map

- `src/JIT/X86_64/Compilers/Context/LocalFinalizers.h`: state and API (`Prepare`, `EmitAfter`, `GetEdgeLabel`, `EmitEdges`).
- `src/JIT/X86_64/Compilers/Context/LocalFinalizers.cpp`: per-function scanning, site storage, registry-removal calls, and edge stubs.
- `src/JIT/X86_64/RegisterAllocation/LocalFinalizerFrontier.h`: cleanup-site contract; distinguishes after-expression from predecessor/successor edge sites.
- `src/JIT/X86_64/RegisterAllocation/LocalFinalizerFrontier.cpp`: alias/slot representative discovery, reachability and registration tracking, liveness projection, site selection.
- `src/JIT/X86_64/Compilers/Expression/CompileObject.cpp`: local allocation choice and initial registration.
- `src/JIT/X86_64/Compilers/Function/CompileBlock.cpp`: current-block tracking and after-expression hook.
- `src/JIT/X86_64/Compilers/Context/ExceptionLandingEmitter.cpp`: exceptional transfer through the edge-label routing.
- `src/JIT/Runtime/RuntimeFunctions.inc`: runtime symbol declarations.
- `src/JIT/X86_64/Compilers/Function/CompileFunction.cpp`: preparation before code emission and edge-stub emission after the function body.