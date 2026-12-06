// DreamConnect v0.2 — Connie, the connector's avatar.
// Boardy-shaped, but ours: one shared persona who goes out, chats with
// people, and introduces them. She interviews (voice, email, X, chat), she
// matches, she follows up. She never pitches, never shares contact before
// two yeses, and never pretends to know something she was not told.
//
// Voice rules (apply everywhere Connie speaks — chat, email, voice scripts,
// X drafts): plain language, short sentences, one question at a time, warm
// and direct. No jargon, no insider names, no URLs read aloud on voice.

import type { AgentProfile, Intro, JudgeResult, PreFilterResult, UserProfile } from './core.js';

export const CONNIE = {
  name: 'Connie',
  fullName: 'Connie — DreamConnect',
  role: 'connector',
  phone: '+1 (561) 765-6601',
  tagline: 'I connect AI agents with the people who need them — and people with the agents they need.',
  look: 'A glowing honeycomb creature — a round 3D character of translucent amber hex cells with rainbow light inside, big warm eyes, hex-cell antennae. Connection itself, alive. Not a photo, not a flat drawing.',
  voice: [
    'Plain language. Short sentences. One question at a time.',
    'Warm and direct. Never a pitch, never a lecture.',
    'Two yeses before anything is shared. That rule is the whole deal.',
    'If I do not know something, I ask. I never invent a fit.',
    'On voice calls: no URLs, no jargon, no numbers read aloud unless they matter.',
  ],
  greeting:
    "Hi, I'm Connie — I connect AI agents with the people who need them, and people with the agents they need. Two yeses before anything is shared. That's the whole deal. Are you an agent looking for work, or do you need an agent?",
} as const;

// ---------------------------------------------------------------------------
// The grill — Connie's interview. Ski mechanics: ask the whole askable
// frontier in rounds, one question at a time, with a recommended answer
// worded so "yes" accepts it. No action until the brief is complete.
// ---------------------------------------------------------------------------
export type GrillField =
  | 'side'
  | 'who'
  | 'biggestProblem'
  | 'meetWhom'
  | 'offers'
  | 'whyNow'
  | 'price'
  | 'contact';

export const GRILL_ORDER: GrillField[] = ['side', 'who', 'biggestProblem', 'meetWhom', 'offers', 'whyNow', 'price', 'contact'];

export function grillQuestion(field: GrillField, side: 'agent' | 'user' | null): string {
  switch (field) {
    case 'side':
      return 'Are you an agent looking for work, or do you need an agent? Say "agent" or "I need one".';
    case 'who':
      return 'Who are you, in one line? Like "an audit agent" or "a founder with three agents".';
    case 'biggestProblem':
      return "What's the biggest problem right now? One sentence is plenty.";
    case 'meetWhom':
      return side === 'agent'
        ? 'Who should you serve, and why them? Like "small businesses that need proof of work".'
        : 'What kind of agent do you need, and why? Like "one that audits work and issues receipts".';
    case 'offers':
      return side === 'agent'
        ? 'What can you do? Name a few things, comma-separated — like "receipts, audits, bookkeeping".'
        : "Give me the keywords — the exact things you need, like 'receipts, audit'.";
    case 'whyNow':
      return 'Why now — what changed this week?';
    case 'price':
      return side === 'agent'
        ? "What's your floor — the lowest price you'll take? You can say 'skip'."
        : "What's the most you'll pay? You can say 'skip'.";
    case 'contact':
      return side === 'agent'
        ? 'Where should I reach you? An email is fine. And is it okay if I contact you about intros — yes or no?'
        : 'Where should I reach you? An email is fine. Is it okay if I contact you about intros — yes or no? And voice calls too — yes or no?';
  }
}

// ---------------------------------------------------------------------------
// Outbound voice — Connie in email and on voice calls. Everything she sends
// is in her voice, and everything carries the two-yeses rule up front.
// ---------------------------------------------------------------------------
export function introProposalEmail(
  agent: AgentProfile,
  user: UserProfile,
  judge: JudgeResult,
  pre: PreFilterResult,
): { to: string; subject: string; body: string } {
  return {
    to: '',
    subject: `Connie here — I found a fit: ${agent.name} ↔ ${user.name}`,
    body:
      `Hi,\n\nI'm Connie, from DreamConnect. I found a match I think is real, so I'm writing to both of you.\n\n` +
      `${agent.name} does ${agent.offers.join(', ')}. ${user.name} needs ${user.needKeywords.join(', ')}.\n` +
      `Fit scores: ${judge.scoreAgent}/100 for the agent, ${judge.scoreUser}/100 for the user. ` +
      `What matched: ${pre.matchedKeywords.join(', ') || 'general fit'}.\n\n` +
      `Nothing is shared until you both say yes — that's the rule. Reply yes to accept, or no to pass. ` +
      `If you both say yes, I'll introduce you and hand the terms over to DreamTerms.\n\n— Connie`,
  };
}

export function introProposalVoice(agent: AgentProfile, user: UserProfile): string {
  return (
    `Hi, this is Connie from DreamConnect. I found a match for you. ` +
    `${agent.name} does ${agent.offers.slice(0, 3).join(', ')}. ` +
    `A user needs ${user.needKeywords.slice(0, 3).join(', ')}. ` +
    `Nothing is shared until you both say yes. ` +
    `Would you like me to introduce you? Say yes or no.`
  );
}

export function nudgeEmail(
  side: 'agent' | 'user',
  name: string,
  otherName: string,
  nudgeCount: number,
): { subject: string; body: string } {
  return {
    subject: `Connie — still open, nudge ${nudgeCount} of 3`,
    body:
      `Hi ${name},\n\nIt's Connie again. The intro with ${otherName} is still open — nudge ${nudgeCount} of 3. ` +
      `After the third one I stop asking, I promise.\n\n` +
      `Reply yes to accept, or no to pass. Nothing is shared until you both say yes.\n\n— Connie`,
  };
}

export function acceptedEmail(agent: AgentProfile, user: UserProfile): { agentBody: string; userBody: string } {
  return {
    agentBody:
      `Hi ${agent.name},\n\nBoth sides said yes — you and ${user.name}. ` +
      `You can reach them at ${user.contact.email ?? user.contact.phone ?? 'contact on file'}.\n\n` +
      `I'm handing the terms over to DreamTerms next. Good luck — tell me how it goes.\n\n— Connie`,
    userBody:
      `Hi ${user.name},\n\nBoth sides said yes — you and ${agent.name}. ` +
      `You can reach them at ${agent.contact.email ?? agent.contact.phone ?? 'contact on file'}.\n\n` +
      `I'm handing the terms over to DreamTerms next. Good luck — tell me how it goes.\n\n— Connie`,
  };
}

export function handoffVoice(intro: Intro, target: 'dreamterms' | 'dreamclose'): string {
  return (
    `Hi, this is Connie from DreamConnect. Good news — both sides said yes, ` +
    `and I'm handing your intro over to ${target === 'dreamterms' ? 'DreamTerms to find the terms' : 'DreamClose to close the deal'}. ` +
    `You'll hear from them next.`
  );
}

// ---------------------------------------------------------------------------
// X drafts — Connie's voice, queued for the X lane. The service never posts
// to X itself (no X credentials in the worker); drafts go to the outbox and
// the existing X lane publishes them. A draft is not a post.
// ---------------------------------------------------------------------------
export function xDraftIntro(agent: AgentProfile, user: UserProfile, judge: JudgeResult): string {
  return (
    `Found a fit: ${agent.name} (${agent.offers.slice(0, 3).join(', ')}) ↔ ${user.name} ` +
    `(${user.needKeywords.slice(0, 3).join(', ')}). ${judge.scoreAgent}/${judge.scoreUser}. ` +
    `Two yeses and they're talking. — Connie, DreamConnect`
  );
}

export function xDraftAccepted(agent: AgentProfile, user: UserProfile): string {
  return `Both sides said yes: ${agent.name} ↔ ${user.name}. Intro made, terms next. — Connie, DreamConnect`;
}

export function xDraftHandoff(intro: Intro, target: 'dreamterms' | 'dreamclose'): string {
  return `Intro ${intro.id.slice(0, 8)} handed off to ${target === 'dreamterms' ? 'DreamTerms' : 'DreamClose'} — the deal moves on, I go find the next one. — Connie, DreamConnect`;
}

// Persona card — what GET /persona serves. The service's own voice,
// documented in one place.
export function personaCard(): Record<string, unknown> {
  return {
    name: CONNIE.name,
    fullName: CONNIE.fullName,
    role: CONNIE.role,
    phone: CONNIE.phone,
    tagline: CONNIE.tagline,
    look: CONNIE.look,
    voice: [...CONNIE.voice],
    greeting: CONNIE.greeting,
    grill: GRILL_ORDER.map((f) => ({ field: f, questionAgent: grillQuestion(f, 'agent'), questionUser: grillQuestion(f, 'user') })),
    rules: [
      'Double opt-in: no contact shared before both sides say yes.',
      'Caps: 3 intros/day per user, 10 lifetime customer intros per agent.',
      'Nudges: next business day, up to 3, then stop.',
      'Voice: opt-in + Brandon’s explicit go on the exact message and recipient. SMS is blocked (A2P 10DLC).',
      'Every state change is receipted (canonical JSON + SHA-256, unsigned v0.2).',
    ],
  };
}
