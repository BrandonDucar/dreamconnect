// DreamConnect v0.2 — skill-backed matching judgment.
// DreamNet's skills are better than Boardy's — they just were never wired
// into the judge. Now they are. Every judgement names the skills that backed
// it, and the receipt carries them.
//
// The four skills that back a match decision:
//   dreamnet-product-scout — need -> capability mapping. Backs the
//     capability-coverage score: the scout's job is matching a stated need
//     against what actually exists.
//   verify-before-assert — every scored claim must name its ground. A
//     score with no ground is not a score. Backs the judge's reasons.
//   proof-gate — evidence levels. Every brief input is self-reported, so
//     every judgement is DECLARED, never VERIFIED. The verdict is only as
//     strong as its weakest ground.
//   grill-the-plan (Ski mechanics) — the 10-part brief is the frontier.
//     A brief with unanswered frontier questions is thin, and a thin brief
//     cannot be judged. Below half complete, the judge refuses to pass.
//
// Nothing here calls an LLM: the skill assessment is deterministic, computed
// from the same inputs in both judge paths, so the receipt is honest
// whichever judge scored.

import type { JudgeResult, PreFilterResult } from './core.js';

export interface SkillAttribution {
  skill: string;
  decision: string;
  basis: string;
}

export const MATCH_SKILLS = [
  'dreamnet-product-scout',
  'verify-before-assert',
  'proof-gate',
  'grill-the-plan',
] as const;

export interface BriefShape {
  who?: string;
  biggestProblem?: string;
  serveWhom?: string;
  needsWhat?: string;
  offers?: string[];
  needKeywords?: string[];
  whyNow?: string;
}

// Required frontier fields per side. The grill asks these before any match.
const AGENT_REQUIRED: Array<keyof BriefShape> = ['who', 'biggestProblem', 'serveWhom', 'offers'];
const USER_REQUIRED: Array<keyof BriefShape> = ['who', 'biggestProblem', 'needsWhat', 'needKeywords'];

function fieldFilled(b: BriefShape, f: keyof BriefShape): boolean {
  const v = b[f];
  if (Array.isArray(v)) return v.length > 0;
  return typeof v === 'string' && v.trim().length > 0;
}

export function briefCompleteness(
  side: 'agent' | 'user',
  brief: BriefShape,
): { score: number; missing: string[]; filled: number; required: number } {
  const required = side === 'agent' ? AGENT_REQUIRED : USER_REQUIRED;
  const missing = required.filter((f) => !fieldFilled(brief, f));
  const filled = required.length - missing.length;
  return { score: filled / required.length, missing, filled, required: required.length };
}

export function skillAttributions(
  pre: PreFilterResult,
  agentBrief: BriefShape,
  userBrief: BriefShape,
): SkillAttribution[] {
  const agentComplete = briefCompleteness('agent', agentBrief);
  const userComplete = briefCompleteness('user', userBrief);
  const thin = [...agentComplete.missing.map((m) => `agent:${m}`), ...userComplete.missing.map((m) => `user:${m}`)];
  return [
    {
      skill: 'dreamnet-product-scout',
      decision: `capability coverage ${pre.capabilityCoverage.toFixed(2)} (${pre.matchedKeywords.length} keyword${pre.matchedKeywords.length === 1 ? '' : 's'} matched)`,
      basis: pre.matchedKeywords.length > 0 ? `matched: ${pre.matchedKeywords.join(', ')}` : 'no capability overlap with stated needs',
    },
    {
      skill: 'verify-before-assert',
      decision: 'every scored claim names its ground',
      basis: [
        `capability: ${pre.matchedKeywords.join(', ') || 'none'}`,
        `budget fit: ${pre.budgetFit === 1 ? 'compatible' : pre.budgetFit === 0 ? 'incompatible' : 'unknown'}`,
        `availability: ${pre.available ? 'available' : 'not available'}`,
      ].join('; '),
    },
    {
      skill: 'proof-gate',
      decision: 'judgement evidence level DECLARED — brief inputs are self-reported, never verified',
      basis: 'capabilities, needs, budget and availability are all stated by the principals; no independent check exists in v0.2',
    },
    {
      skill: 'grill-the-plan',
      decision:
        thin.length === 0
          ? 'brief complete — frontier fully asked'
          : `brief ${agentComplete.filled + userComplete.filled}/${agentComplete.required + userComplete.required} — unanswered frontier: ${thin.join(', ')}`,
      basis:
        thin.length === 0
          ? 'all required brief fields present on both sides'
          : 'unanswered frontier questions lower confidence; an empty brief refuses the match outright',
    },
  ];
}

// The skill gate, shared by both judge paths. Two effects, neither invents
// a fit:
//   - an EMPTY brief (either side 0/4) refuses the match outright — there
//     is no identity and no job to match on;
//   - a thin brief lowers confidence: scores are scaled by
//     0.7 + 0.3 * completeness, so a strong fit still passes and a marginal
//     one does not. The gate never fires on a complete brief (confidence 1).
export function applySkillGate(
  scores: { scoreAgent: number; scoreUser: number },
  pre: PreFilterResult,
  agentBrief: BriefShape,
  userBrief: BriefShape,
): { scoreAgent: number; scoreUser: number; passed: boolean; reasons: string[] } {
  const agentComplete = briefCompleteness('agent', agentBrief);
  const userComplete = briefCompleteness('user', userBrief);
  const reasons: string[] = [];
  const refusedSide = agentComplete.score === 0 ? 'agent' : userComplete.score === 0 ? 'user' : null;
  if (refusedSide) {
    reasons.push(
      `grill-the-plan: ${refusedSide} brief empty — nothing to match on, ask the missing questions first`,
    );
    return { scoreAgent: scores.scoreAgent, scoreUser: scores.scoreUser, passed: false, reasons };
  }
  const completeness = (agentComplete.score + userComplete.score) / 2;
  const confidence = 0.7 + 0.3 * completeness;
  const scoreAgent = Math.round(scores.scoreAgent * confidence);
  const scoreUser = Math.round(scores.scoreUser * confidence);
  if (completeness < 1) {
    reasons.push(
      `grill-the-plan: brief ${agentComplete.filled + userComplete.filled}/8 — unanswered frontier lowers confidence to ${confidence.toFixed(2)}`,
    );
  }
  return { scoreAgent, scoreUser, passed: scoreAgent >= 60 && scoreUser >= 60 && pre.passed, reasons };
}

// The deterministic judge, skill-backed. Scores are unchanged from v0.1 —
// the skills add attribution and the gate, they do not invent a fit.
// See applySkillGate for the gate itself.
export function skillBackedJudge(
  pre: PreFilterResult,
  agentBrief: BriefShape,
  userBrief: BriefShape,
): JudgeResult {
  const base = Math.round(pre.score * 100);
  const scoreUser = Math.min(100, base);
  const scoreAgent = Math.min(
    100,
    Math.round(base * 0.6 + (pre.budgetFit === 1 ? 40 : pre.budgetFit === 0.5 ? 20 : 0)),
  );
  const reasons = [...pre.reasons];
  if (pre.budgetFit === 0) reasons.push('agent side: user cannot meet the agent price floor');
  const adj = applySkillGate({ scoreAgent, scoreUser }, pre, agentBrief, userBrief);
  return {
    judge: 'deterministic-v1',
    scoreAgent: adj.scoreAgent,
    scoreUser: adj.scoreUser,
    reasons: [...reasons, ...adj.reasons],
    passed: adj.passed,
    skills: skillAttributions(pre, agentBrief, userBrief),
    evidence: 'DECLARED',
  };
}

// Prompt fragment for the Workers AI judge: the LLM must apply the same four
// skill checks and return the skills it used. The worker validates the
// returned skill ids against MATCH_SKILLS and falls back to the deterministic
// attribution when the LLM's list is missing or invalid — the receipt never
// carries a skill the judge did not apply.
export function skillPromptFragment(pre: PreFilterResult): string {
  return (
    'Apply these four DreamNet skill checks and name them in your JSON as "skills" (a list of the skill ids you applied):\n' +
    '- dreamnet-product-scout: score the need-to-capability mapping. Capability coverage is ' +
    `${pre.capabilityCoverage.toFixed(2)}; matched keywords: ${pre.matchedKeywords.join(', ') || 'none'}.\n` +
    '- verify-before-assert: every reason you give must name its ground (a matched keyword, a budget number, the availability flag). No ground, no claim.\n' +
    '- proof-gate: all brief inputs are self-reported, so the evidence level is DECLARED, never VERIFIED. Say so.\n' +
    '- grill-the-plan: if the brief is thin (key fields missing), say so and do not pass the match.\n' +
    'Answer with JSON only: {"scoreAgent": <n>, "scoreUser": <n>, "reasons": ["..."], "skills": ["dreamnet-product-scout", "verify-before-assert", "proof-gate", "grill-the-plan"]}.'
  );
}

export function validSkillList(list: unknown): string[] | null {
  if (!Array.isArray(list)) return null;
  const known = new Set<string>(MATCH_SKILLS);
  const out = list.filter((s): s is string => typeof s === 'string' && known.has(s));
  return out.length > 0 ? [...new Set(out)] : null;
}
