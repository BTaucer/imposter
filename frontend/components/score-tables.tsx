const TABLES: { title: string; rows: [string, string][] }[] = [
  {
    title: "Civil (najviše 3)",
    rows: [
      ["Glasao/la za nekog uljeza, u bilo kojem glasanju", "+1"],
      ["Za uljeza već u prvom glasanju", "još +1"],
      ["Svi uljezi uhvaćeni (dobivaju svi civili, i izbačeni)", "+1"],
    ],
  },
  {
    title: "Uljez",
    rows: [
      ["Izbačen je civil, a uljez ostaje u igri (broji se najviše dvaput)", "+2"],
      ["Neotkriven do kraja runde", "+2"],
      ["S 1 uljezom: uhvaćen, ali pogodi riječ", "+2"],
    ],
  },
]

/** The two tables of docs/scoring.md. */
export function ScoreTables() {
  return (
    <>
      {TABLES.map(({ title, rows }) => (
        <table className="score" key={title}>
          <caption>{title}</caption>
          <tbody>
            {rows.map(([what, points]) => (
              <tr key={what}>
                <td>{what}</td>
                <td>{points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </>
  )
}
