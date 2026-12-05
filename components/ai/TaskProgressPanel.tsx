"use client";

export type TaskStepStatus =
  | "COMPLETED"
  | "IN_PROGRESS"
  | "PENDING"
  | "BLOCKED"
  | "FAILED";

export type TaskStep = {
  id: string;
  title: string;
  status: TaskStepStatus;
  percent: number;
  detail?: string;
};

function statusSymbol(status: TaskStepStatus): string {
  switch (status) {
    case "COMPLETED":
      return "✓";
    case "IN_PROGRESS":
      return "●";
    case "BLOCKED":
      return "!";
    case "FAILED":
      return "✕";
    default:
      return "○";
  }
}

function statusClass(status: TaskStepStatus): string {
  return `is-${status.toLowerCase().replace("_", "-")}`;
}

/**
 * Renders real, server-reported multi-step execution progress.
 * Never rendered for standard portfolio Q&A or simulated tasks.
 */
export default function TaskProgressPanel({
  steps,
  overallPercent,
}: {
  steps: TaskStep[];
  overallPercent?: number;
}) {
  if (!steps || steps.length === 0) return null;

  const computedOverall =
    typeof overallPercent === "number"
      ? Math.max(0, Math.min(100, Math.round(overallPercent)))
      : Math.round(
          steps.reduce((acc, s) => acc + Math.max(0, Math.min(100, s.percent)), 0) /
            steps.length
        );

  return (
    <div className="ai-task-panel" role="region" aria-label="Task execution progress">
      <div className="ai-task-head">
        <span>Execution Progress</span>
        <strong>{computedOverall}%</strong>
      </div>
      <div className="ai-task-bar" aria-hidden="true">
        <div className="ai-task-bar-fill" style={{ width: `${computedOverall}%` }} />
      </div>
      <ul className="ai-task-list">
        {steps.map((step) => (
          <li key={step.id} className={`ai-task-item ${statusClass(step.status)}`}>
            <span className="ai-task-icon" aria-hidden="true">
              {statusSymbol(step.status)}
            </span>
            <div className="ai-task-copy">
              <div className="ai-task-row">
                <span className="ai-task-title">{step.title}</span>
                <span className="ai-task-meta">
                  {step.status.replace("_", " ")} · {Math.round(step.percent)}%
                </span>
              </div>
              {step.detail && <p className="ai-task-detail">{step.detail}</p>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
