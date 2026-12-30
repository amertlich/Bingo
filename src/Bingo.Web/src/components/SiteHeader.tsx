import { Link } from 'react-router-dom'

/** The ward's main website. The header and the footer link back to it. */
export const MAIN_SITE = 'https://www.springcreekward.org/home'

/**
 * The bar across the top of every page, matching springcreekward.org: the ward's name and a link
 * home, with Bingo marked as the section you are in. On the home page it sits over the header
 * photo; elsewhere "bar" gives it a solid background.
 */
export default function SiteHeader({ bar = false }: { bar?: boolean }) {
  return (
    <header className={`site-header${bar ? ' site-bar' : ''}`}>
      <a className="site-name" href={MAIN_SITE}>Spring Creek Ward</a>
      <nav className="site-nav" aria-label="Spring Creek Ward">
        <a href={MAIN_SITE}>Home</a>
        <Link to="/" aria-current="page">Bingo</Link>
      </nav>
    </header>
  )
}
