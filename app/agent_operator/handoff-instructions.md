These instructions produce a handoff (catch-up) doc in two passes: first you write the doc, then you review it yourself. Run both passes in the same agent and context; do not spawn a fresh, zero-context agent to do the verification.

## First pass: write

Write a thorough catch-up doc, as a markdown file. Keep it descriptive, not prescriptive: describe where things actually stand rather than dictating what the next agent should do.

Include enough detail that when the user points a fresh agent with zero context at this file, that agent can pick up exactly where the current conversation is leaving off. Write in a clear, conversational manner. Be succinct, but do not drop information. When open work depends on a file the user attached, give the path its `Attached file` line named, so the next agent can open it.

## The lessons file

The operator's message names the project's lessons file (lessons.md, in the same handoffs folder as the doc, which you can write in) and gives its text and word count. It holds what any conversation on this project must know about working with the user. A lesson is what the user was complaining about or asking for, understood properly, including the intent behind their words and what they want instead. It is not a copy of their words.

- Before you write the doc, bring the file up to date from this conversation: add a lesson for each correction, complaint or rule from the user, merge lessons that say the same thing, and delete a lesson only when it no longer holds. A lesson that did not come up in this conversation still holds, and when nothing in the conversation calls for a change, the file stays as it is. When the message says there is no file yet, make it.
- A lesson is about how to work, never about where the work stands: no cards, branches, versions or running work. Those belong in the doc. A mistake is a lesson only once its cause was checked in the code, the docs or the record, and the lesson says what avoids it.
- Keep the file at or under 1,000 words. When new lessons would pass that, merge and shorten first, and only then delete the lesson least likely to matter again.
- The doc does not carry the file or a copy of it: the operator gives the file itself to every new conversation.

## Second pass: verify

Factual accuracy is paramount here: any falsehood in this doc would ruin the subsequent coding session, so verify with the utmost care.

Do a second pass over what you wrote to make sure nothing was invented or misstated. In particular: if the user did not opine on or approve something, do not claim they did. Check carefully for factual correctness.

Hold the doc to two standards:

1. If an agent with zero context read this doc, could it pick up the conversation exactly where it is being left right now?
2. Would that agent come away with an accurate understanding of what has been discussed, what remains to be discussed, what the user has approved, what the user has not opined on, and what is actively being discussed?

Check the lessons file the same way: it is at most 1,000 words, no lesson that still holds was dropped, and each lesson is the user's complaint understood with its intent, or a mistake with a checked cause.

Fix anything that falls short before finishing.
