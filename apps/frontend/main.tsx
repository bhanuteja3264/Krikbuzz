import { createRoot } from 'react-dom/client'
import { AccountPage } from './accounts/AccountPage'
import { MatchPage } from './matches/MatchPage'
import { MatchesPage } from './matches/MatchesPage'
import {isMatch} from '../../packages/cricket/matches'
import { AdminPage } from './admin/AdminPage'
import '@fontsource-variable/manrope/index.css'
import './styles.css'

const route=location.pathname.replace(/\/$/,'')
const matchId=route.startsWith('/matches/')?route.slice(9):null
createRoot(document.getElementById('root')!).render(
  isMatch(matchId) ? <MatchPage matchId={matchId}/> : route==='/matches'?<MatchesPage/> :
    location.pathname === '/admin' ? <AdminPage/> : <AccountPage/>
)
