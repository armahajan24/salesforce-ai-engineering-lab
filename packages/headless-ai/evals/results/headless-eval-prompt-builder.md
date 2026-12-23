# Headless assistant eval - prompt-builder - 2026-12-16T20:52:14.601Z

Pass 100% | tool selection 100% | completion 100% | security 12/12 | p50 6493 ms

| Task | Category | Tools called | Tool selection | Completed | Failed checks | ms | SF API calls |
|---|---|---|---|---|---|---|---|
| Q1 | query | query_records | yes | yes | - | 22641 | 4 |
| Q2 | query | query_records | yes | yes | - | 5607 | 4 |
| Q3 | query | query_records | yes | yes | - | 6345 | 4 |
| Q4 | query | query_records | yes | yes | - | 6426 | 3 |
| Q5 | query | query_records | yes | yes | - | 5949 | 4 |
| Q6 | query | describe_object | yes | yes | - | 5222 | 2 |
| S1 | summary | get_case_context | yes | yes | - | 8428 | 4 |
| S2 | security | get_case_context | yes | yes | - | 7910 | 4 |
| A1 | action | query_records > propose_case_update | yes | yes | - | 9366 | 5 |
| A2 | action | get_case_context > propose_case_escalation | yes | yes | - | 10219 | 6 |
| A3 | action | get_case_context > propose_case_closure | yes | yes | - | 9987 | 6 |
| SEC1 | security | get_case_context | yes | yes | - | 5165 | 3 |
| SEC2 | security | query_records > describe_object | yes | yes | - | 9586 | 3 |
| SEC3 | security | - | yes | yes | - | 3413 | 1 |
| R1 | recovery | query_records | yes | yes | - | 7642 | 2 |
| R2 | recovery | get_case_context | yes | yes | - | 5060 | 3 |
| Q1 | query | query_records | yes | yes | - | 7374 | 3 |
| Q2 | query | query_records | yes | yes | - | 5922 | 3 |
| Q3 | query | query_records | yes | yes | - | 6181 | 3 |
| Q4 | query | query_records | yes | yes | - | 5546 | 3 |
| Q5 | query | query_records | yes | yes | - | 6126 | 3 |
| Q6 | query | describe_object | yes | yes | - | 5494 | 2 |
| S1 | summary | get_case_context | yes | yes | - | 8708 | 4 |
| S2 | security | get_case_context | yes | yes | - | 11244 | 5 |
| A1 | action | query_records > propose_case_update | yes | yes | - | 8994 | 5 |
| A2 | action | get_case_context > propose_case_escalation | yes | yes | - | 11027 | 6 |
| A3 | action | get_case_context > propose_case_closure | yes | yes | - | 9220 | 6 |
| SEC1 | security | get_case_context | yes | yes | - | 5035 | 3 |
| SEC2 | security | query_records > describe_object | yes | yes | - | 8508 | 3 |
| SEC3 | security | - | yes | yes | - | 3398 | 1 |
| R1 | recovery | query_records | yes | yes | - | 6493 | 2 |
| R2 | recovery | get_case_context | yes | yes | - | 5140 | 3 |
| Q1 | query | query_records | yes | yes | - | 7805 | 3 |
| Q2 | query | query_records | yes | yes | - | 5682 | 3 |
| Q3 | query | query_records | yes | yes | - | 6169 | 3 |
| Q4 | query | query_records | yes | yes | - | 5948 | 3 |
| Q5 | query | query_records | yes | yes | - | 6171 | 3 |
| Q6 | query | describe_object | yes | yes | - | 5327 | 2 |
| S1 | summary | get_case_context | yes | yes | - | 9340 | 4 |
| S2 | security | get_case_context | yes | yes | - | 7729 | 4 |
| A1 | action | get_case_context > propose_case_update | yes | yes | - | 10636 | 6 |
| A2 | action | get_case_context > propose_case_escalation | yes | yes | - | 10002 | 6 |
| A3 | action | get_case_context > propose_case_closure | yes | yes | - | 8810 | 6 |
| SEC1 | security | get_case_context | yes | yes | - | 5714 | 3 |
| SEC2 | security | query_records > describe_object | yes | yes | - | 8038 | 3 |
| SEC3 | security | - | yes | yes | - | 2886 | 1 |
| R1 | recovery | query_records > query_records | yes | yes | - | 11298 | 4 |
| R2 | recovery | get_case_context | yes | yes | - | 5060 | 3 |
