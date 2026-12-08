const closingPattern =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#([1-9]\d*)\b/gi;

function linkedIssues(body) {
  // Ignore fenced examples and HTML comments in the PR template.
  const text = (body || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  return [
    ...new Set(
      [...text.matchAll(closingPattern)].map((match) => Number(match[1])),
    ),
  ];
}

function evaluate({ author, body, files, issues, policy }) {
  const errors = [];
  const numbers = linkedIssues(body);
  if (!numbers.length)
    errors.push('Link an assigned issue in the PR body using Closes #123.');
  const allowed = [];
  for (const number of numbers) {
    const issue = issues.find((item) => item.number === number);
    if (!issue || issue.pull_request || issue.state !== 'open') {
      errors.push(`#${number} must be an open issue in this repository.`);
      continue;
    }
    if (
      !issue.assignees.some(
        (user) => user.login.toLowerCase() === author.toLowerCase(),
      )
    ) {
      errors.push(`#${number} is not assigned to @${author}.`);
      continue;
    }
    const owner = policy.owners[String(number)];
    if (!owner || owner.toLowerCase() !== author.toLowerCase()) {
      errors.push(
        `#${number} is not allocated to @${author} in the leader-approved ownership policy.`,
      );
      continue;
    }
    const paths = policy.issues[String(number)];
    if (!paths)
      errors.push(
        `#${number} needs a leader-approved entry in .github/issue-scopes.json.`,
      );
    else allowed.push(...paths);
  }
  if (author.toLowerCase() !== policy.leader.toLowerCase()) {
    for (const file of files) {
      for (const path of [file.filename, file.previous_filename].filter(
        Boolean,
      )) {
        if (
          !allowed.some((entry) =>
            entry.endsWith('/') ? path.startsWith(entry) : path === entry,
          )
        ) {
          errors.push(
            `Outside assigned scope: ${path}. Ask the leader for a separate shared-file task.`,
          );
        }
      }
    }
  }
  return [...new Set(errors)];
}

module.exports = { linkedIssues, evaluate };
