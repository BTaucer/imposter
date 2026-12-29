import Link from "next/link"
import { BACK, Icon } from "@/components/icons"
import { JsonLd } from "@/components/json-ld"
import { ScoreTables } from "@/components/score-tables"
import { INTRO, QUESTIONS, STEPS } from "@/lib/how-to-play"
import { RULES_PATH, SITE_URL, pageMetadata } from "@/lib/site"

export const metadata = pageMetadata({
  title: "Kako se igra Imposter: pravila igre",
  description: "Pravila igre Imposter na hrvatskom: tijek runde, glasanje, bodovanje i česta pitanja. Za 3 do 12 igrača, na jednom mobitelu ili online.",
  path: RULES_PATH,
})

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  url: `${SITE_URL}${RULES_PATH}`,
  inLanguage: "hr",
  about: { "@id": `${SITE_URL}/#game` },
  mainEntity: QUESTIONS.map(({ question, answer }) => ({
    "@type": "Question",
    name: question,
    acceptedAnswer: { "@type": "Answer", text: answer },
  })),
}

export default function RulesPage() {
  return (
    <main id="app">
      <JsonLd data={STRUCTURED_DATA} />
      <article className="s guide">
        <header className="w top">
          <Link className="ic" href="/" aria-label="Natrag na igru"><Icon>{BACK}</Icon></Link>
          <h1>Kako se igra Imposter</h1>
        </header>
        <div className="scr">
          <div className="w">
            <p>{INTRO}</p>
            <section className="blk">
              <h2>Tijek runde</h2>
              <ol>
                {STEPS.map(({ title, text }, i) => (
                  <li key={title}>
                    <h3>{i + 1}. {title}</h3>
                    <p>{text}</p>
                  </li>
                ))}
              </ol>
            </section>
            <section className="blk">
              <h2>Kako se boduje</h2>
              <ScoreTables />
            </section>
            <section className="blk">
              <h2>Česta pitanja</h2>
              <dl>
                {QUESTIONS.map(({ question, answer }) => (
                  <div key={question}>
                    <dt>{question}</dt>
                    <dd>{answer}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <Link className="btn" href="/">Igraj</Link>
          </div>
        </div>
      </article>
    </main>
  )
}
