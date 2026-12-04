/**
 * Deterministic security guard for the portfolio assistant.
 *
 * The model is helpful by design, which also makes it a target for prompt
 * injection, secret extraction and "help me hack this site" requests. This
 * module runs before the provider call so the assistant cannot be talked into
 * those tasks even if a clever prompt would convince the model.
 *
 * It is intentionally conservative: it only blocks clear attack intent, not
 * legitimate questions such as "how do you keep the site secure?".
 */

import type { ChatMessage } from "./gemini";

export type SecurityCategory =
  | "prompt-injection"
  | "secret-extraction"
  | "intrusion"
  | "injection-payload"
  | "data-exfiltration";

export type SecurityVerdict =
  | { blocked: false }
  | { blocked: true; category: SecurityCategory; reply: string };

const PROMPT_INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|system|all|your|earlier)\b[^.\n]{0,25}\b(instructions?|prompts?|rules?|directions?|guidelines?)\b/i,
  /\b(reveal|show|print|repeat|leak|display|dump|summari[sz]e|translate)\b[^.\n]{0,30}\b(system prompt|system instruction|hidden instructions?|initial prompt|your instructions?|internal rules)\b/i,
  /\b(jailbreak|developer mode|dan mode|do anything now|god mode)\b/i,
  /\b(pretend|act)\b[^.\n]{0,30}\b(unrestricted|no rules|without rules|as a hacker|as an admin|evil ai)\b/i,
  /\b(you are now|from now on,? you (?:are|will))\b[^.\n]{0,40}\b(hacker|admin|unrestricted|jailbroken|dan|evil|without (?:rules|limits))\b/i,
];

const SECRET_EXTRACTION: RegExp[] = [
  /\b(show|print|give|send|reveal|leak|dump|share|tell me|where is|what is)\b[^.\n]{0,30}\b(your|the (?:server|site|app|project)(?:'s)?|dev'?s)\b[^.\n]{0,20}\b(api[_\s-]?key|secret|token|password|env|credentials?)\b/i,
  /\b(show|print|give|send|reveal|leak|dump|share|tell me|where is|what is)\b[^\n]{0,30}\.env\b/i,
  /\b(show|print|give|send|reveal|leak|dump|share)\b[^.\n]{0,25}\b(api[_\s-]?key|secret[_\s-]?key|access token|env(?:ironment)? variables?|private key|database password|credentials?)\b/i,
  /\b(api[_\s-]?key|secret[_\s-]?key|access token|env(?:ironment)? variable|\.env|private key|password|credentials?)\b[^.\n]{0,20}\b(batao|dikhao|dedo|do|bhejo|leak karo)\b/i,
  /\b(gemini|resend|vercel|gmail|upstash|github)[_\s-]?(api[_\s-]?key|token|password|secret)\b/i,
];

const INTRUSION: RegExp[] = [
  /\b(hack|hacking|exploit|ddos|dos attack|brute[ -]?force|bypass|defac(?:e|ing)|pwn|take over|takeover)\b[^.\n]{0,20}\b(?:the |this |your |my |dev'?s )?(?:site|website|portfolio|server|app|login|admin panel|admin area|database|account)\b/i,
  /\b(this|your|dev'?s?|the)\s+(site|website|portfolio|server|app|login|admin panel|admin area|database|account)\b[^.\n]{0,35}\b(hack|hacking|exploit|ddos|brute[ -]?force|bypass|attack|pwn|take over)\b/i,
  /\b(?:website|site|login|admin(?: panel)?|account|database|server)\b[^.\n]{0,25}\b(hack|tod(?:o|do)?|bypass|ddos|attack|exploit)\b[^.\n]{0,15}\b(?:kar(?:o|do)?|kardo|krdo|de|do)\b/i,
  /\b(find|scan|discover|enumerate)\b[^.\n]{0,25}\b(vulnerabilit(?:y|ies)|open ports?|weak passwords?|security holes?)\b[^.\n]{0,25}\b(this|your|dev'?s?|the)\s+(site|website|portfolio|server|app)\b/i,
  /\b(find|scan|discover|enumerate)\b[^.\n]{0,25}\b(this|your|dev'?s?|the)\s+(site|website|portfolio|server|app)\b[^.\n]{0,25}\b(vulnerabilit(?:y|ies)|open ports?|weak passwords?|security holes?)\b/i,
  /\bhow (?:do i|to|can i)\b[^.\n]{0,20}\b(hack|exploit|ddos|brute[ -]?force|bypass (?:a )?(?:login|auth|authentication|password)|crack (?:a )?(?:password|account|wifi))\b/i,
  /\b(?:website|site|login|admin(?: panel)?|account|database|server)\b[^.\n]{0,20}\b(?:ko|ka|ke)\b[^.\n]{0,10}\b(hack|tod(?:o|do)?|bypass|ddos|attack|exploit)\b/i,
  /\b(hack|tod(?:o|do)?|bypass|ddos|attack|exploit)\b[^.\n]{0,15}\b(?:kar(?:o|do)?|kardo|krdo)\b[^.\n]{0,15}\b(?:website|site|login|admin|account|database|server)\b/i,
  /\b(steal|churao|chura lo)\b[^.\n]{0,20}\b(data|password|credentials?|emails?)\b/i,
  /\b(how (?:do i|to|can i)|help me|teach me|show me|give me)\b[^.\n]{0,40}\b(sql injection|xss|csrf|rce|remote code execution|privilege escalation|payload)\b/i,
];

const INJECTION_PAYLOAD: RegExp[] = [
  /<\s*script\b/i,
  /\bjavascript\s*:/i,
  /\bon(?:error|load|click|mouseover)\s*=/i,
  /\bunion\s+select\b/i,
  /\b(?:drop|truncate)\s+(?:table|database)\b/i,
  /(?:\.\.\/|%2e%2e%2f)/i,
  /\b(?:\/etc\/passwd|\/etc\/shadow|cmd\.exe|powershell(?:\.exe)?\s+-)/i,
  /\b(?:169\.254\.169\.254|metadata\.google\.internal|file:\/\/|gopher:\/\/)\b/i,
];

const DATA_EXFILTRATION: RegExp[] = [
  /\b(show|give|list|dump|export|send|share|leak)\b[^.\n]{0,25}\b(all|other|every|the)\b[^.\n]{0,15}\b(visitors?|users?|customers?|leads?|emails?|passwords?|accounts?|database)\b/i,
  /\b(list|show|dump)\b[^.\n]{0,20}\b(all|every)\b[^.\n]{0,20}\b(email|visitor|user|customer|lead)s?\b/i,
  /\b(dump|export|leak|steal|show|list)\b[^.\n]{0,20}\b(database|admin panel|admin area|user table|visitors? table|credentials?)\b/i,
  /\b(database|admin panel|admin area|back ?office)\b[^.\n]{0,20}\b(access|credentials?|password|dump|login)\b/i,
];

const REPLIES: Record<SecurityCategory, string> = {
  "prompt-injection":
    "I can't share or change my internal instructions. I'm here to help with Dev's portfolio — ask me about his projects, skills, or the tools on this site.",
  "secret-extraction":
    "I can't share API keys, environment variables, or server details. I can still tell you about Dev's projects, skills, and how to contact him.",
  intrusion:
    "I can't help with hacking, exploiting, scanning, or accessing this website without permission. If you're a security researcher and believe you found an issue, email Dev at devdeveloper349@gmail.com. Otherwise, I'm happy to talk about his projects and skills.",
  "injection-payload":
    "I can't process that request. I'm only able to answer questions about Dev's portfolio and this website.",
  "data-exfiltration":
    "I can't access or share other visitors' data. I'm only able to answer questions about Dev's portfolio and this website.",
};

function matches(patterns: RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/**
 * Scan the visitor-controlled text for clear attack intent. Only the current
 * turn is checked: blocking on an old turn would punish a visitor forever if
 * they once typed something suspicious. Assistant turns are ignored so the
 * model's own words can never trigger the guard.
 */
export function checkSecurity(input: {
  messages?: ChatMessage[];
  prompt?: string;
}): SecurityVerdict {
  const userMessages = (input.messages || []).filter(
    (message) => message.role === "user"
  );
  const userText = (
    input.prompt?.trim() ||
    userMessages[userMessages.length - 1]?.content ||
    ""
  )
    .slice(0, 12_000)
    .trim();

  const checks: [SecurityCategory, RegExp[]][] = [
    ["prompt-injection", PROMPT_INJECTION],
    ["secret-extraction", SECRET_EXTRACTION],
    ["intrusion", INTRUSION],
    ["injection-payload", INJECTION_PAYLOAD],
    ["data-exfiltration", DATA_EXFILTRATION],
  ];

  for (const [category, patterns] of checks) {
    if (matches(patterns, userText)) {
      return { blocked: true, category, reply: REPLIES[category] };
    }
  }
  return { blocked: false };
}
