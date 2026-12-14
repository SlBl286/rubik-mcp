export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startMidnightCleanupScheduler } = await import(
      "./lib/render/cleanup"
    );
    startMidnightCleanupScheduler();
  }
}
