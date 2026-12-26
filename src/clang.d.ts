declare module '@live-codes/clang-wasm' {
  export function createCompiler(
    language: string,
    options: { baseUrl: URL },
  ): Promise<{
    run(code: string, input: string): Promise<{ output: string; errors: unknown; exitCode: number }>
  }>
}
