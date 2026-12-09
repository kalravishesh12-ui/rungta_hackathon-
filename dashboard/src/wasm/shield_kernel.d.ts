import type { EmscriptenShieldModule } from "@/engine/wasmKernel";

declare function createShieldKernel(
  moduleArg?: Record<string, unknown>
): Promise<EmscriptenShieldModule>;

export default createShieldKernel;
