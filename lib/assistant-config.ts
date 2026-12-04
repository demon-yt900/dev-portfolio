/**
 * Client-safe assistant configuration.
 *
 * This module is imported by the chat UI. It must never contain the system
 * prompt, provider credentials or the full server-side knowledge base.
 */

export type AssistantMode = "chat" | "about" | "projects" | "features" | "contact";

export const ASSISTANT_MODES: {
  id: AssistantMode;
  label: string;
  hint: string;
}[] = [
  { id: "chat", label: "Portfolio guide", hint: "Ask anything about Dev or this site" },
  { id: "about", label: "About Dev", hint: "Background, skills and focus" },
  { id: "projects", label: "Projects", hint: "Gemi 2.0, INDFood and more" },
  { id: "features", label: "Website tour", hint: "Every module and tool" },
  { id: "contact", label: "Contact", hint: "Public email and socials" },
];

export const PORTFOLIO_SUGGESTIONS = [
  "Tell me about this developer.",
  "What projects has he built?",
  "Explain the INDFood project.",
  "What is Binary Art Studio?",
  "What tools can I use on this website?",
];
