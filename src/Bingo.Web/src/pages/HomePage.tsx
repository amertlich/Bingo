import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import type { Goal, WardStats } from '../api'
import { useApp } from '../appState'
import BingoGrid from '../components/BingoGrid'
import SiteHeader, { MAIN_SITE } from '../components/SiteHeader'
import { longDate } from '../text'

export default function HomePage() {
  const { card, session } = useApp()
  const [stats, setStats] = useState<WardStats | null>(null)
  const [pickedId, setPickedId] = useState(card.goals[0]?.id)

  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null))
  }, [])

  const cardLink = session ? (session.kind === 'person' ? '/card' : '/household') : '/signin'
  const picked = card.goals.find((g) => g.id === pickedId)
  const total = stats?.totalHouseholds ?? 0
  // Counted by cell, not by goal: after a space closes, a household may have filled it with either
  // the original goal or its replacement.
  const householdsDone = (goal: Goal) => stats?.cellHouseholdsDone[card.grid.indexOf(goal.id)] ?? 0

  const checklists = card.goals.filter((g) => g.kind === 'checklist')
  const counters = card.goals.filter((g) => g.kind === 'counter' && g.wardTarget)
  // Goals that share a "total" label add up to one figure: both scripture checklists make "Books of scripture read".
  const totals = new Map<string, number>()
  for (const goal of card.goals) {
    if (goal.total) totals.set(goal.total, (totals.get(goal.total) ?? 0) + (stats?.goals[goal.id]?.total ?? 0))
  }

  return (
    <div className="home">
      <div className="hero">
        <SiteHeader />
        <div className="hero-body">
          <h1>Ward Bingo {card.year}</h1>
          <p className="hero-intro">
            A card for everyone in the ward, and one each household shares. Tap a space to see what it asks, then
            open your own card to mark what you've done.
          </p>
          <Link className="button button-on-photo" to={cardLink}>Open my card</Link>
        </div>
      </div>

      <main className="home-main">

        <section className="ward-card">
          <div className="panel ward-card-grid">
            <BingoGrid
              card={card}
              cells={card.grid}
              cell={(goal) => {
                const done = householdsDone(goal)
                // Sequential tint: more households finished, deeper blue. The number carries the same fact.
                const share = total > 0 ? done / total : 0
                return {
                  className: goal.id === pickedId ? 'is-selected' : '',
                  background: `rgba(30, 108, 147, ${(0.06 + 0.3 * share).toFixed(3)})`,
                  ariaLabel: `${goal.title}: ${done} of ${total} households`,
                  footer: stats ? <span className="cell-tally">{done}</span> : null,
                  onClick: () => setPickedId(goal.id),
                }
              }}
            />
            <p className="note">The number on each space is how many households have finished it. Darker spaces are further along.</p>
          </div>

          {picked && (
            <aside className="panel selected-space" aria-live="polite">
              <p className="eyebrow">Selected space</p>
              <h2>{picked.title}</h2>
              <p>{picked.description}</p>
              {picked.status === 'upcoming' && picked.opens && <p className="status">Opens on {longDate(picked.opens)}.</p>}
              {stats && picked.status !== 'upcoming' && (
                <div className="selected-tally">
                  <span className="big-number">{householdsDone(picked)}</span>
                  <span className="muted">of {total} households have finished this space</span>
                </div>
              )}
              <Link className="text-link" to={cardLink}>Open my card to mark it</Link>
            </aside>
          )}
        </section>

        {stats && (
          <section className="stats">
            <div className="stats-head">
              <h2>How the ward is doing</h2>
              <p className="muted">
                Totals only. No names, no individual cards. Finished spaces count once per household; scripture,
                service and temple counts are per person.
              </p>
            </div>

            <div className="tiles">
              <Tile value={stats.householdsTakingPart} label="Households taking part" detail={`of ${stats.totalHouseholds} in the ward`} />
              <Tile value={stats.spacesFinished} label="Spaces finished" detail="across every household" />
              <Tile value={stats.bingos} label="Bingos" detail="five in a row, any direction" />
              {[...totals].map(([label, value]) => (
                <Tile key={label} value={value} label={label} detail="so far this year" />
              ))}
            </div>

            <div className="charts">
              {checklists.map((goal) => (
                <BarList key={goal.id} title={goal.title} counts={stats.goals[goal.id]?.items ?? {}} items={goal.items ?? []} />
              ))}
              {counters.map((goal) => {
                const count = stats.goals[goal.id]?.total ?? 0
                const target = goal.wardTarget ?? 1
                return (
                  <div key={goal.id} className="panel chart">
                    <h3>{goal.title}</h3>
                    <p className="muted small">One goal the whole ward shares</p>
                    <div className="selected-tally">
                      <span className="big-number">{count.toLocaleString()}</span>
                      <span className="muted">of {target.toLocaleString()}</span>
                    </div>
                    <div className="meter" role="img" aria-label={`${count} of ${target}`}>
                      <div style={{ width: `${Math.min(100, (100 * count) / target)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        <footer className="home-footer">
          <span>Only you and your household can see your card. This page shows ward totals.</span>
          <span>
            This is not an official website of the Church of Jesus Christ of Latter-day Saints. This website is
            provided for members of the Spring Creek Ward.
          </span>
          <a className="text-link" href={MAIN_SITE}>Back to springcreekward.org</a>
        </footer>
      </main>
    </div>
  )
}

function Tile({ value, label, detail }: { value: number; label: string; detail: string }) {
  return (
    <div className="panel tile">
      <div className="big-number">{value.toLocaleString()}</div>
      <div className="tile-label">{label}</div>
      <div className="muted small">{detail}</div>
    </div>
  )
}

/** One bar per checklist item: how many people have finished it. One series, so no legend. */
function BarList({ title, items, counts }: { title: string; items: string[]; counts: Record<string, number> }) {
  const max = Math.max(1, ...items.map((item) => counts[item] ?? 0))
  return (
    <div className="panel chart">
      <h3>{title}</h3>
      <p className="muted small">People who have finished each one</p>
      <div className="bars">
        {items.map((item) => {
          const count = counts[item] ?? 0
          return (
            <div key={item} className="bar-row" title={`${item}: ${count} ${count === 1 ? 'person' : 'people'}`}>
              <span>{item}</span>
              <span className="bar-track"><span className="bar" style={{ width: `${(100 * count) / max}%` }} /></span>
              <span className="bar-value">{count}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
