import { useState } from 'react'
import { useAuth } from '../../../context/AuthContext'
import { useDashboardData } from '../../../hooks/useDashboardData'
import { useRealtimeRefresh } from '../../../hooks/useRealtimeRefresh'
import DataStatusBanner from '../../../components/ui/DataStatusBanner'
import TalepListesi from '../../../components/satin-alma/TalepListesi'
import MuhasebeSatinAlma from './MuhasebeSatinAlma'

// Satın Alma sayfası: tüm projelerin talepleri. Muhasebe yalnızca faturalanacak talepleri görür.
export default function TabSatinAlma(props) {
  const { isMuhasebe } = useAuth()
  return isMuhasebe ? <MuhasebeTalepleri {...props} /> : <TalepListesi {...props} />
}

function MuhasebeTalepleri({ openRequestId, onOpenedRequest, onSelectedRequestChange }) {
  const [projectFilter, setProjectFilter] = useState('all')
  const { data: overview, refreshing, error, refetch } = useDashboardData('get_satin_alma_overview_all', {})
  const requests = overview?.requests || []
  useRealtimeRefresh(['purchase_requests'], refetch)

  const projects = new Map()
  requests.forEach(r => { if (r.project_id) projects.set(r.project_id, r.project_name || r.project_id) })
  const projectOptions = [...projects].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'tr'))

  return (
    <div>
      <DataStatusBanner error={error} refreshing={refreshing} onRetry={refetch} />
      <MuhasebeSatinAlma
        requests={requests}
        refreshing={refreshing}
        onRefresh={refetch}
        projectOptions={projectOptions}
        projectFilter={projectFilter}
        onProjectFilter={setProjectFilter}
        openRequestId={openRequestId}
        onOpenedRequest={onOpenedRequest}
        onSelectedRequestChange={onSelectedRequestChange}
      />
    </div>
  )
}
