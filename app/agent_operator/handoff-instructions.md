These instructions produce a handoff (catch-up) doc in two passes: first you write the doc, then you review it yourself. Run both passes in the same agent and context; do not spawn a fresh, zero-context agent to do the verification.

## First pass: write

Write a thorough catch-up doc, as a markdown file. Keep it descriptive, not prescriptive: describe where things actually stand rather than dictating what the next agent should do.

Include enough detail that when the user points a fresh agent with zero context at this file, that agent can pick up exactly where the current conversation is leaving off. Write in a clear, conversational manner. Be succinct, but do not drop information.

## Second pass: verify

Factual accuracy is paramount here: any falsehood in this doc would ruin the subsequent coding session, so verify with the utmost care.

Do a second pass over what you wrote to make sure nothing was invented or misstated. In particular: if the user did not opine on or approve something, do not claim they did. Check carefully for factual correctness.

Hold the doc to two standards:

1. If an agent with zero context read this doc, could it pick up the conversation exactly where it is being left right now?
2. Would that agent come away with an accurate understanding of what has been discussed, what remains to be discussed, what the user has approved, what the user has not opined on, and what is actively being discussed?

Fix anything that falls short before finishing.
