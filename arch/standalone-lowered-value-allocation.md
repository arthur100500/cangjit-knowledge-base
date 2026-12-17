# Standalone lowered-value allocation

Decision: Numeration assigns IDs to every ordered lowered ABI parameter, including implicit operands, followed by CHIR locals. CHIR parameter and local uses resolve to these IDs, while implicit operands have distinct IDs by lowered-signature index. Liveness conservatively retains implicit operands throughout the function until their synthetic uses are modeled. Interference and stack allocation operate on lowered-value IDs. `LowValID` and `ValID` are `size_t` aliases that distinguish lowered values from CHIR value IDs visually. The lowering signature and resulting placement remain available to function code generation.

Use the common CHIR value lookup for originals and locals, and translate lowered signature positions with `GetParamId` for implicit operands. Placement and interference accept the resulting lowered-value ID without parameter-specific accessors.

Alternatives: continuing to number only CHIR values omits implicit operands; assigning hidden slots separately splits placement ownership. Precise implicit liveness was deferred because CHIR does not expose all generated-code uses. Incoming ABI locations remain separate from working locations.
