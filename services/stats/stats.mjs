// Turns every submission for one assignment into the numbers the
// instructor dashboard needs. No AWS in here, so it is easy to test.

const NEED_HELP_LIMIT = 20;

export function computeStats(assignmentId, items) {
  const byStudent = new Map();
  for (const item of items) {
    if (!byStudent.has(item.studentId)) byStudent.set(item.studentId, []);
    byStudent.get(item.studentId).push(item);
  }

  // Each student's attempts, oldest first. The last one is their current state.
  const latest = [];
  const attempts = new Map();
  for (const [studentId, list] of byStudent) {
    list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    latest.push(list[list.length - 1]);
    attempts.set(studentId, list.length);
  }

  // Most common vulnerabilities: what is still open in each student's latest attempt.
  const vulns = new Map();
  for (const sub of latest) {
    const seenTypes = new Set();
    for (const f of sub.findings ?? []) {
      const v = vulns.get(f.type) ?? { type: f.type, students: 0, occurrences: 0 };
      v.occurrences += 1;
      if (!seenTypes.has(f.type)) {
        v.students += 1;
        seenTypes.add(f.type);
      }
      vulns.set(f.type, v);
    }
  }
  const commonVulnerabilities = [...vulns.values()].sort(
    (a, b) => b.students - a.students || b.occurrences - a.occurrences || a.type.localeCompare(b.type)
  );

  // Fix rate over time: per day, how many issues were fixed vs newly introduced.
  const days = new Map();
  let issuesFixed = 0;
  for (const item of items) {
    const date = String(item.createdAt).slice(0, 10);
    const d = days.get(date) ?? { date, submissions: 0, fixed: 0, introduced: 0 };
    d.submissions += 1;
    d.fixed += item.diff?.fixed?.length ?? 0;
    d.introduced += item.diff?.new?.length ?? 0;
    issuesFixed += item.diff?.fixed?.length ?? 0;
    days.set(date, d);
  }
  const fixRateByDay = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Students who may need help: high-severity issues still open in their latest attempt.
  const needHelp = latest
    .map((sub) => ({
      studentId: sub.studentId,
      attempts: attempts.get(sub.studentId),
      openHighSeverity: (sub.findings ?? []).filter((f) => f.severity === "high").length,
      openTotal: (sub.findings ?? []).length,
      lastSubmittedAt: sub.createdAt,
    }))
    .filter((s) => s.openHighSeverity > 0)
    .sort((a, b) => b.openHighSeverity - a.openHighSeverity || b.attempts - a.attempts || a.studentId.localeCompare(b.studentId))
    .slice(0, NEED_HELP_LIMIT);

  return {
    assignmentId,
    totalSubmissions: items.length,
    students: byStudent.size,
    issuesFixed,
    issuesOpen: latest.reduce((n, s) => n + (s.findings?.length ?? 0), 0),
    commonVulnerabilities,
    fixRateByDay,
    needHelp,
  };
}