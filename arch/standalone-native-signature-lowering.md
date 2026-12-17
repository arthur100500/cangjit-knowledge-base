# Standalone native signature lowering

Decision: Lower native Cangjie function signatures into ordered explicit and implicit operands with their effective machine types before assigning calling-convention locations. Select override source types when present; place indirect return first, base pointers immediately after their associated parameters, and generic, outer, then this TypeInfos last. C functions, virtual calls and wrappers use separate paths.

TypeRegistry owns the distinction between compile-time-known layouts, including zero-sized layouts, and runtime-dependent layouts. Aggregate layouts propagate dynamic members. Fixed-stack allocation and fixed field offsets cannot consume dynamic layouts. Enum layout is deliberately unsupported for this incremental change, as approved by the user; unsupported layouts must not be mistaken for dynamic layouts.

The lowering declarations and implementation live in `src/Machine/Lowering.h` and `Lowering.cpp`. `LoweredValue` identifies either a CHIR local or a lowered ABI operand by its position in `LoweredSignature::params`; this includes implicit operands. Using the source parameter index was rejected because distinct lowered operands can share it. This representation alone does not migrate numeration, liveness, allocation, or entry emission.

Alternatives: deriving ABI locations directly from CHIR types mixes Cangjie lowering with machine placement; representing unknown sizes as zero conflates runtime-dependent and known zero-sized types. Both were rejected for ABI correctness.
