import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useApp } from './appState'
import LoadGuard from './components/LoadGuard'
import SiteHeader from './components/SiteHeader'
import CardPage from './pages/CardPage'
import HomePage from './pages/HomePage'
import HouseholdPage from './pages/HouseholdPage'
import SignInPage from './pages/SignInPage'

// The lanterns bring a 3D library with them, so it is only fetched when someone opens them.
const LanternsPage = lazy(() => import('./pages/LanternsPage'))

export default function App() {
  const { session } = useApp()
  const { pathname } = useLocation()
  const signedInHome = session?.kind === 'person' ? '/card' : '/household'

  return (
    <>
      {/* The home page places the header over its photo, and the lanterns fill the screen; every other
          page gets it as a solid bar. */}
      {pathname !== '/' && !pathname.startsWith('/lanterns/') && <SiteHeader bar />}
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/signin" element={session ? <Navigate to={signedInHome} replace /> : <SignInPage />} />
        {/* A household PIN has no card of its own, so it only ever sees the household card. */}
        <Route path="/card" element={session?.kind === 'person' ? <CardPage /> : <Navigate to={session ? '/household' : '/signin'} replace />} />
        <Route path="/household" element={session ? <HouseholdPage /> : <Navigate to="/signin" replace />} />
        <Route path="/lanterns/:goalId" element={<LoadGuard><Suspense fallback={<div className="lanterns" />}><LanternsPage /></Suspense></LoadGuard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}
