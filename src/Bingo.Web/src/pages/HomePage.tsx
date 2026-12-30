import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { Goal, WardStats } from '../api'
import { useApp } from '../appState'
import BingoGrid from '../components/BingoGrid'
import { LanternIcon, PrintIcon } from '../components/icons'
import SiteHeader, { MAIN_SITE } from '../components/SiteHeader'
import { longDate } from '../text'

export default function HomePage() {
  const { card, session } = useApp()
  const navigate = useNavigate()
  const [stats, setStats] = useState<WardStats | null>(null)
  const [pickedId, setPickedId] = useState(card.goals[0]?.id)

  useEffect(() => {
    api.stats().then(setStats).catch(() => setStats(null))
  }, [])

  const cardLink = session ? (session.kind === 'person' ? '/card' : '/household') : '/signin'
  const picked = card.goals.find((g) => g.id === pickedId)
  // The busiest space sets the scale for the tint. The size of the ward list is never shown or sent.
  const most = Math.max(1, ...(stats?.cellHouseholdsDone ?? []))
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
                const share = done / most
                // Once selected, a space with messages shows a lantern, and a second tap opens them.
                const selected = goal.id === pickedId
                const lanterns = selected && hasLanterns(goal)
                return {
                  className: selected ? 'is-selected' : '',
                  background: `rgba(30, 108, 147, ${(0.06 + 0.3 * share).toFixed(3)})`,
                  ariaLabel: `${goal.title}: ${households(done)}${lanterns ? '. Open the lanterns' : ''}`,
                  footer: (
                    <>
                      {stats && <span className="cell-tally">{done}</span>}
                      {lanterns && <span className="cell-lantern"><LanternIcon /></span>}
                    </>
                  ),
                  onClick: () => (lanterns ? navigate(`/lanterns/${goal.id}`) : setPickedId(goal.id)),
                }
              }}
            />
            <div className="ward-card-foot">
              <p className="note">The number on each space is how many households have finished it. Darker spaces are further along.</p>
              {/* Made ahead of time from goals.json: see "The printed card" in the README. */}
              <a className="button print-button" href="/ward-bingo-card.pdf" download={`Ward Bingo ${card.year}.pdf`} aria-label="Print: download the card as a PDF">
                <PrintIcon />Print
              </a>
            </div>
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
                  <span className="muted">{householdsDone(picked) === 1 ? 'household has' : 'households have'} finished this space</span>
                </div>
              )}
              {hasLanterns(picked) && (
                <Link className="button button-primary lantern-button" to={`/lanterns/${picked.id}`}><LanternIcon />Read what people did</Link>
              )}
              <Link className="text-link" to={cardLink}>Open my card to mark it</Link>
            </aside>
          )}
        </section>

        {stats && (
          <section className="stats">
            <h2 className="stats-head">How the ward is doing</h2>

            <div className="tiles">
              <Tile value={stats.householdsTakingPart} label="Households taking part" detail="with something marked on a card" />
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
                const figures = (
                  <>
                    <h3>{goal.title}</h3>
                    <p className="muted small">One goal the whole ward shares</p>
                    <div className="selected-tally">
                      <span className="big-number">{count.toLocaleString()}</span>
                      <span className="muted">of {target.toLocaleString()}</span>
                    </div>
                    <div className="meter" role="img" aria-label={`${count} of ${target}`}>
                      <div style={{ width: `${Math.min(100, (100 * count) / target)}%` }} />
                    </div>
                  </>
                )
                return goal.messages ? (
                  <Link key={goal.id} className="panel chart chart-link" to={`/lanterns/${goal.id}`}>
                    {figures}
                    <span className="lantern-invite"><LanternIcon />Read what people did</span>
                  </Link>
                ) : (
                  <div key={goal.id} className="panel chart">{figures}</div>
                )
              })}
            </div>
          </section>
        )}

        <footer className="home-footer">
          <span>Only you and your household can see your card. This page shows ward totals, and the messages people choose to share.</span>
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

const hasLanterns = (goal: Goal) => goal.messages && goal.status !== 'upcoming'

const households = (count: number) => `${count} ${count === 1 ? 'household' : 'households'}`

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
