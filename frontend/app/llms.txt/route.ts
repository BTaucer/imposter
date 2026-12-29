import { INTRO, QUESTIONS, STEPS } from "@/lib/how-to-play"
import { HOME_DESCRIPTION, RULES_PATH, SITE_NAME, SITE_URL } from "@/lib/site"

export const dynamic = "force-static"

/** A plain summary of the site for AI assistants, see https://llmstxt.org. */
export function GET() {
  const text = `# ${SITE_NAME}

> ${HOME_DESCRIPTION}

${INTRO}

## Stranice

- [Igra](${SITE_URL}/): početna stranica, ovdje se igra
- [Kako se igra](${SITE_URL}${RULES_PATH}): pravila, bodovanje i česta pitanja

## Tijek runde

${STEPS.map((s, i) => `${i + 1}. ${s.title}: ${s.text}`).join("\n")}

## Česta pitanja

${QUESTIONS.map((q) => `### ${q.question}\n\n${q.answer}`).join("\n\n")}
`
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
