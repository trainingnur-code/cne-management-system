// Browser-only bounded aggregate-free diagnostics. No payloads, URLs, tokens or IDs.
export type ApiTiming = { action: string; elapsedMs: number; backendMs: number | null; ok: boolean; at: number };
const recent: ApiTiming[] = [];
let generation = 0;
export function apiTimingGeneration(): number { return generation; }
export function recordApiTiming(action: string, elapsedMs: number, backendMs: unknown, ok: boolean, startedGeneration: number): void {
  const measuredQuiz = /^(getQuizHomeCore|getQuizHomeDashboard|startQuizScored|getQuizScoredBatch|saveQuizScoredBatch|completeQuizScored|getQuizScoredResult|getQuizMyHistory|getQuizPracticeBatch|getQuizPracticeQuestion|getQuizImage|cancelQuizScored)$/.test(action);
  if (generation !== startedGeneration || (!measuredQuiz && /quiz|posttest|qr|otp/i.test(action))) return; // only named Quiz actions; QR/OTP remain excluded
  recent.push({action, elapsedMs: Math.max(0, Math.round(elapsedMs)),
    backendMs: typeof backendMs === 'number' && Number.isFinite(backendMs) && backendMs >= 0 ? Math.round(backendMs) : null,
    ok, at: Date.now()});
  if (recent.length > 100) recent.shift();
}
export function getApiTimings(): ApiTiming[] { return recent.map(item => ({...item})); }
export function clearApiTimings(): void { generation += 1; recent.length = 0; }
