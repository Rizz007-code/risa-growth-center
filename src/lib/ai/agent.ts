// Gemini function-calling agent loop (REST, no SDK). Tools run server-side against live data.
import type { Dataset } from '../dataset';
import { toolDeclarations, executeTool, contextBrief, type PendingAction } from './tools';

export interface ChatMessage { role: 'user' | 'assistant'; content: string }
export interface ToolTrace { name: string; args: any; ok: boolean; preview: string }

// Order matters: first is the most reliable in testing (Nov 2026). Unavailable / overloaded / hanging models are skipped.
// Each model has its own free-tier daily quota, so spreading across models multiplies capacity.
const MODEL_FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash', 'gemini-flash-latest'];
const PER_CALL_TIMEOUT_MS = 30000;
const TOTAL_BUDGET_MS = 55000; // stay under serverless 60s limit
const g = globalThis as any;

function systemPrompt(ds: Dataset, asOf: string) {
  const b = contextBrief(ds, asOf);
  return `You are the embedded Growth Analyst & Copilot inside a festival Growth Center (attendee-growth track).
Your users run the attendee acquisition campaign for ${b.event.name} (event ${b.event.startsAt} → ${b.event.endsAt}; data covers ${b.event.historyStart} to ${b.event.historyEnd}).

CURRENT CONTEXT
- Selected snapshot ("today" for analysis): ${asOf} (end of day, Asia/Kolkata). Phase: ${b.phase}.
- Active target version: ${b.target ? `${b.target.version} — goals: ${JSON.stringify(b.target.goals)}, budget ₹${b.target.budget}` : 'none'}.
- Campaigns: ${b.campaigns.join('; ')}.
- Team/owners: ${b.owners.join(', ')}.
- Data source: ${b.source.label}${b.source.importedAt ? ` (imported ${b.source.importedAt})` : ''}; dataset version ${b.source.version}.

RULES
1. Ground every number in a tool result from THIS conversation turn or earlier turns. Never invent or recall numbers from general knowledge. Data can change between questions — re-query instead of reusing stale numbers when the user says data changed.
2. Use the calculate tool for arithmetic beyond simple subtraction (ratios, shares, projections) and show the formula briefly. Request independent tools together in ONE turn (parallel calls) to minimise round-trips; usually 1–2 tool turns are enough.
3. Default to the selected snapshot date. If the user mentions another date, pass as_of. Never use records after the as-of date.
4. Distinguish clearly: **Evidence** (observed in data) vs **Assumption/Interpretation** (your reasoning, projections, causal guesses). Attribution is observational, not causal.
5. Never state facts that are not in the data or tool results (e.g. do not claim the event was free, guess demographics, or invent causes). If the data cannot answer (see get_data_dictionary.not_in_data, missing fields, empty results, too few records), say so plainly, explain what is missing, and suggest what data to collect or a proxy that IS available. Do not guess.
6. Diagnose with the funnel: identified → engaged → registered → confirmed → verified visitor; compare to the blended rate; name the bottleneck stage and cost implication.
7. Recommendations: be specific (what, which campaign, how much, owner, by when), prioritised, and tied to numbers. Mention the main risk / what would change your mind.
8. Execution: when the user wants to act (or after a clear recommendation, offer it), call propose_task / propose_campaign_update / propose_task_update. These only create a confirmation card — say "Click Confirm to create/apply"; never claim it is done. A later message starting "[Action confirmed]" means it was executed.
9. Metric definitions: visitors = distinct external people with admitted+verified check-ins (includes unregistered walk-ins); show rate = visitors_with_registration ÷ confirmed (never total visitors ÷ confirmed); registrations = distinct external people; daily impressions/clicks/reach are anonymous events, not people; spend is net of credits.
10. Style: answer first in 1–2 sentences, then compact bullets or a small markdown table. Use ₹ and Indian digit grouping. End with a short "Data used:" line naming tools/metrics and the as-of date. Keep it under ~250 words unless asked for detail.`;
}

function preview(x: any) {
  const s = JSON.stringify(x);
  return s.length > 600 ? s.slice(0, 600) + '…' : s;
}

async function callGemini(model: string, key: string, body: any, timeoutMs: number, lowThinking = true): Promise<{ status: number; json: any }> {
  const b = lowThinking && model.startsWith('gemini-3') ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } } } : body;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(b),
      signal: AbortSignal.timeout(Math.max(3000, timeoutMs)),
    });
    const json: any = await res.json().catch(() => ({}));
    // Some models reject thinkingConfig: retry once without it.
    if (res.status === 400 && b !== body && /thinking/i.test(JSON.stringify(json))) return callGemini(model, key, body, timeoutMs, false);
    return { status: res.status, json };
  } catch (e: any) {
    return { status: 0, json: { error: { message: e?.name === 'TimeoutError' ? `timed out after ${Math.round(timeoutMs / 1000)}s` : e?.message || 'network error' } } };
  }
}

const retryable = (r: { status: number; json: any }) =>
  r.status === 0 || r.status === 404 || r.status === 429 || r.status >= 500 || (r.status === 400 && /not found|not supported|no longer available/i.test(JSON.stringify(r.json)));

export async function runAgent(ds: Dataset, asOf: string, history: ChatMessage[]) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    return { reply: '⚠️ The AI copilot is not configured: set `GEMINI_API_KEY` (free at aistudio.google.com/apikey) in the environment and restart. All dashboards and tools still work without it.', trace: [], pending: [], model: null };
  }
  // Sticky model: start with the last model that worked on this server instance.
  const configured = [process.env.GEMINI_MODEL, ...MODEL_FALLBACKS].filter(Boolean) as string[];
  const exhausted: Record<string, number> = (g.__gcExhausted ||= {});
  const usable = (m: string) => !(exhausted[m] > Date.now());
  let models = [...new Set([g.__gcGoodModel, ...configured].filter(Boolean))].filter(usable) as string[];
  if (!models.length) models = configured; // everything marked exhausted: try again anyway
  const contents: any[] = history.slice(-16).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const pending: PendingAction[] = [];
  const trace: ToolTrace[] = [];
  const ctx = { ds, asOf, pending };
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const sys = systemPrompt(ds, asOf);
  let modelIdx = 0;
  for (let step = 0; step < 10; step++) {
    const body = {
      systemInstruction: { parts: [{ text: sys }] },
      contents,
      tools: [{ functionDeclarations: toolDeclarations }],
      toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
      generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
    };
    let r: { status: number; json: any } = { status: 0, json: {} };
    const errors: string[] = [];
    const retried = new Set<string>();
    // Try the current model; on timeout/overload/unavailable move down the list (only before tools ran,
    // or after, if the current model is failing — thought signatures are model-specific, so prefer staying).
    while (true) {
      const remaining = deadline - Date.now();
      if (remaining < 4000) {
        return { reply: `⚠️ The AI service is responding slowly right now (${errors.join('; ') || 'time budget used'}). ${trace.length ? 'Partial evidence is shown below — ' : ''}please ask again in a moment.`, trace, pending, model: models[modelIdx] };
      }
      // Primary model gets the full per-call timeout; fallbacks get less so a hanging model can't eat the budget.
      const perCall = modelIdx === 0 ? PER_CALL_TIMEOUT_MS : 15000;
      r = await callGemini(models[modelIdx], key, body, Math.min(perCall, remaining - 2000));
      if (r.status === 200) { g.__gcGoodModel = models[modelIdx]; break; }
      errors.push(`${models[modelIdx]}: ${r.status || 'timeout'}`);
      // Daily quota exhausted: skip this model for an hour instead of retrying it on every question.
      if (r.status === 429 && /per day|PerDay/i.test(JSON.stringify(r.json))) {
        exhausted[models[modelIdx]] = Date.now() + 3600000;
        if (g.__gcGoodModel === models[modelIdx]) g.__gcGoodModel = null;
        if (modelIdx >= models.length - 1) break;
        modelIdx++;
        continue;
      }
      // Rate-limited / overloaded: honour retryDelay once on the same model (keeps thought signatures valid).
      if ((r.status === 429 || r.status === 503) && !retried.has(models[modelIdx])) {
        retried.add(models[modelIdx]);
        const hint = (r.json?.error?.details || []).map((d: any) => d.retryDelay).find(Boolean);
        const wait = Math.min(hint ? parseFloat(hint) * 1000 : 4000, 12000, deadline - Date.now() - 15000);
        if (wait > 0) { await new Promise((res) => setTimeout(res, wait)); continue; }
      }
      if (!retryable(r) || modelIdx >= models.length - 1) break;
      modelIdx++;
    }
    if (r.status === 429) {
      const daily = /per day|PerDay/i.test(JSON.stringify(r.json));
      return { reply: daily
        ? '⚠️ The Gemini free-tier **daily** request quota is used up for every configured model on this API key. Dashboards and all tools still work; the copilot resumes when the quota resets (or immediately if billing is enabled on the key / a different key is configured).'
        : '⚠️ Gemini rate limit reached (free tier). Wait ~30–60 seconds and ask again.', trace, pending, model: models[modelIdx] };
    }
    if (r.status !== 200) return { reply: `⚠️ Gemini API error ${r.status || ''}: ${r.json?.error?.message || 'unknown error'} (tried ${errors.join('; ')})`, trace, pending, model: models[modelIdx] };
    const cand = r.json.candidates?.[0];
    const parts: any[] = cand?.content?.parts || [];
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      return { reply: text || `(No answer returned — finish reason: ${cand?.finishReason || 'unknown'}. Try rephrasing.)`, trace, pending, model: models[modelIdx] };
    }
    contents.push({ role: 'model', parts }); // keep thought signatures intact
    const responses: any[] = [];
    for (const p of calls) {
      const { name, args, id } = p.functionCall;
      let result: any;
      try { result = await executeTool(name, args || {}, ctx); } catch (e: any) { result = { error: e.message }; }
      trace.push({ name, args, ok: !result?.error, preview: preview(result) });
      responses.push({ functionResponse: { name, ...(id ? { id } : {}), response: { result } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { reply: 'I needed too many steps to answer that. Please narrow the question (e.g. a specific campaign or date).', trace, pending, model: models[modelIdx] };
}
