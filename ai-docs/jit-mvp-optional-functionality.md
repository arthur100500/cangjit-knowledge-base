Which JIT subsystems are optional optimizations for an MVP, and which support runtime correctness?

# Summary

The recently removed `LocalFinalizers` frontier was an optional *early cleanup* mechanism, but its removal changes finalizer timing and retention. The interference graph is currently unused by the stack allocator, but is intentionally retained as input to the planned better register allocator; its construction is overhead until that consumer exists. Do **not** remove liveness analysis wholesale: safepoint root metadata depends on it. Lazy compilation is a performance feature, but not a one-line deletion because the current call machinery relies on its interfaces.

## Classification

| Subsystem | MVP classification | Evidence and caveat |
|---|---|---|
| Local-finalizer frontier (`LocalFinalizers`, `LocalFinalizerFrontier`) | Optional early cleanup; already removed | It emitted runtime removal calls at last-use sites. Retaining registration until region lifecycle is the chosen tradeoff, but finalizer timing changes; runtime region-end behavior remains unverified in JIT sources. See `arch/jit-local-finalizer-deferral.md`. |
| Interference-graph construction (`LivenessInterferenceGraphBuilder`) | Planned register-allocation groundwork; not needed for baseline MVP, but intentionally retained | `CompileFunction::CompileToAddressImpl` builds it, but `TrivialStackRegalloc::Allocate` currently checks only node count and discards edges. Thus it has no effect on today's generated code and adds compile-time work/memory. Per the intended allocator direction, retain it and make the future allocator consume it rather than treating it as dead code. The existing issue is `ai-issues/060-jit-unused-interference-graph.md`. `InterferenceGraph` also supplies `Liveness`'s bitmap-word type. |
| Liveness analysis | Required by current precise-GC implementation | `SafepointRecorder::Record` calls `ComputeSafepointLiveness`, which uses `Liveness::GetLiveBefore` / `GetLiveIn` to select live references at each safepoint. Safepoint analysis also checks definite initialization, exceptional try-result edges, and derived-reference bases. Removing liveness without replacing this root analysis can produce incorrect GC maps and unsafe collection. |
| Repeated safepoint CFG / must-initialization analysis | Compile-time optimization opportunity, not a runtime feature | `ComputeSafepointLiveness` reconstructs CFG reachability and runs forward must-initialization for each safepoint. Reusing immutable per-function results could lower JIT compile time; preserve the per-safepoint root/provenance and exceptional-edge rules. `ai-issues/061-jit-repeated-safepoint-analysis.md` records this. |
| Lazy function compilation and resolver stubs | Startup/memory optimization, but not safe to simply delete | `CompileFunctionStub` and `FunctionResolver` compile a function on its first call and patch the call site. Removing the machinery requires replacing it with an explicit policy, such as eager compilation of reachable functions or direct materialization. This changes compile timing, memory use, recursion/failure paths, and whether an unsupported but never-called function prevents startup. |
| Physical register allocation / stack-slot reuse | Planned optimization; not required for MVP correctness | `TrivialStackRegalloc` assigns each CHIR value a stack location and does not currently use graph edges to assign physical registers or reuse locations. The intended better allocator will consume the retained interference graph. GC roots, derived references, call clobbers, exception edges, and stack growth make that implementation correctness-sensitive. |
| Safepoint, frame, and exception metadata | Correctness/runtime integration, not optional optimization | Calls that can reach runtime/GC use `SafepointRecorder`; function publication serializes metadata; exception landing pads and call-site records are emitted for unwinding. Removing these requires replacing their runtime contracts, not just accepting slower code. |

## Practical MVP recommendation

1. Keep the already-approved local-finalizer deferral, while documenting the region-end timing tradeoff.
2. Retain the interference graph as groundwork for the planned register allocator. It currently has compile-time cost but no allocation effect; wire it into the allocator when that work is undertaken.
3. Keep `Liveness` and safepoint root classification. Optimize repeated CFG/init analysis only as a semantics-preserving compile-time refactor.
4. Keep lazy compilation until an explicit eager/on-demand replacement is designed; it is optional as a policy but currently part of call resolution.
5. Keep all runtime metadata and ABI plumbing unless an alternative supplies the same GC/unwind/call guarantees.

## Source map

- `src/JIT/X86_64/Compilers/Function/CompileFunction.cpp`: constructs liveness and the graph; publishes metadata and registers lazy call sites.
- `src/JIT/X86_64/RegisterAllocation/TrivialStackRegalloc.cpp`: ignores the graph after checking its node count and assigns stack locations.
- `src/JIT/X86_64/RegisterAllocation/LivenessInterferenceGraphBuilder.cpp`: graph construction.
- `src/JIT/X86_64/RegisterAllocation/SafepointLiveness.cpp`: liveness, reachability, definite initialization, and reference provenance for GC roots.
- `src/JIT/X86_64/Compilers/Context/SafepointRecorder.cpp`: records precise root metadata at emitted runtime calls.
- `src/JIT/X86_64/Compilers/Function/CompileFunctionStub.cpp`, `src/JIT/X86_64/LazyCalls/FunctionResolver.cpp`: lazy compile-on-first-call path.
- `ai-issues/060-jit-unused-interference-graph.md`, `ai-issues/061-jit-repeated-safepoint-analysis.md`: existing optimization/refactor candidates.