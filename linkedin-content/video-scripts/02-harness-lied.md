# Video 2 (about 60 seconds): "My test harness lied to me"

**Hook (0–5s).** "My test harness told me Code Analyzer found five of ten bugs. It found three."

**Story (5–35s).** Screen: the first RESULTS table, then the fixed one.
"I counted any warning near a buggy line as a hit. So an ESLint rule about short variable names got
credit for catching a crash. After mapping each rule to the kind of bug it's actually about: three."

**Second one (35–50s).** Screen: Jest output, 1/5 then 5/5.
"Same week: my Jest harness said my own reference tests were broken. They weren't. The mock didn't
apply when tests ran from a temp folder."

**Close (50–60s).** "So now CI checks the harness itself: the reference suite has to pass on the
fixed app and fail on every broken one. Measure the ruler before you measure anything with it."
