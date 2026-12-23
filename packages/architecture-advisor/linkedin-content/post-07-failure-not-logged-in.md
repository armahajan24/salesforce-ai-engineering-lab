# Post 7 (failure): "subtype": "success", "is_error": true

My runner calls `claude -p --output-format json` for each experiment and stores tokens, cost and duration.

First real run: 9 seconds, $0.00, and a perfectly valid JSON envelope. It even said `"subtype": "success"`.

My validator happily scored it: 13 of 13 required sections missing.

The "design" was one line: "Not logged in · Please run /login".

Two problems stacked:
1. The CLI on the machine wasn't logged in. The desktop app I was working in authenticates through its own
   host, and a child process can't use that. (Before that, the CLI refused to start at all because it
   detected it was nested inside another Claude Code session.)
2. My runner checked "did stdout parse as JSON", not "did it succeed". The process had exited 1 and the
   JSON had `is_error: true`. I read neither.

Fixes: the runner now fails the run on `is_error`. And since logging in is something only I should do,
the recorded experiment used an isolated subagent with the exact same prompt (same SHA-256). The results
say so, and say what that costs: no dollar figures, only tokens and duration.

The `claude -p` path is still there for anyone with a logged-in CLI.

A parseable response is a transport detail. Read the fields that say whether it worked.

#ClaudeCode #AIEngineering #Automation #LessonsLearned
